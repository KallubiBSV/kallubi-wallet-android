/**
 * Adress-Suche (Scan) für Seeds.
 *
 * - Gap-Limit: Es wird so lange weitergesucht, bis GAP unbenutzte Adressen in Folge
 *   kommen (Standard 20, siehe src/config/wallet.ts; "Tiefensuche" 100/500/1000).
 *   Getrennt für Empfangs-Kette (/0/i) und Wechselgeld-Kette (/1/i).
 * - Nutzt WhatsOnChain-Bulk-Abfragen (20 Adressen pro Anfrage, max. 3 parallel).
 * - Fehler werden NICHT als 0 verschluckt: Die Suche bricht mit Meldung ab.
 */
import { GAP_LIMIT_CHANGE, GAP_LIMIT_RECEIVE, MAX_SCAN_ADDRESSES, WOC_BULK_MAX } from '../config/wallet';
import { fetchAddressesUsed, fetchBalancesBulk } from './chain';
import { deriveAddress, SCAN_PATHS } from './wallet';

export type ScanHit = {
  index: number;
  path: string;
  address: string;
  /** Guthaben in sats; null = unbekannt */
  sats: number | null;
  /** Anzahl Transaktionen (0 = nie benutzt) */
  txCount?: number;
  error?: string;
};

export type Derive = (path: string) => string;

/** Basis-Konto (ohne /Kette/Index) je Wallet-Vorlage. null = nur eine einzelne Adresse. */
export function accountBaseForPreset(preset: string): string | null {
  switch (preset) {
    case 'rock':
      return "m/0'";
    case 'centbee':
      return "m/44'/0/0";
    case 'ellipal':
    case 'electrum236':
    case 'exodus':
    case 'relayx':
      return "m/44'/236'/0'";
    case 'simply':
      return "m/44'/145'/0'";
    case 'handcash':
    case 'kallubi':
      return null;
    default:
      return "m/44'/0'/0'";
  }
}

/** Basis-Konto aus einem vollständigen Pfad (m/.../Kette/Index) ermitteln. */
export function accountBaseFromPath(path: string): string | null {
  const m = /^(m(?:\/\d+'?)*)\/[01]\/\d+$/.exec(path);
  return m ? m[1] : null;
}

/**
 * Reine Gap-Logik (testbar ohne Netzwerk):
 * Läuft eine Kette ab, bis `gap` unbenutzte Adressen in Folge kommen.
 */
export async function scanChain(
  derive: Derive,
  base: string,
  chain: 0 | 1,
  gap: number,
  isUsed: (addresses: string[]) => Promise<Map<string, number>>,
  max = MAX_SCAN_ADDRESSES,
  onProgress?: (checked: number) => void
): Promise<ScanHit[]> {
  const hits: ScanHit[] = [];
  let unused = 0;
  let i = 0;
  while (unused < gap && i < max) {
    const n = Math.min(WOC_BULK_MAX, max - i);
    const batch = Array.from({ length: n }, (_, k) => {
      const path = `${base}/${chain}/${i + k}`;
      return { index: i + k, path, address: derive(path) };
    });
    const used = await isUsed(batch.map((b) => b.address));
    for (const b of batch) {
      if (unused >= gap) break;
      const count = used.get(b.address) ?? 0;
      if (count > 0) {
        hits.push({ ...b, sats: null, txCount: count });
        unused = 0;
      } else {
        unused++;
      }
    }
    i += n;
    onProgress?.(i);
  }
  return hits;
}

async function addBalances(hits: ScanHit[]): Promise<ScanHit[]> {
  if (!hits.length) return hits;
  const bal = await fetchBalancesBulk(hits.map((h) => h.address));
  return hits.map((h) => ({ ...h, sats: bal.get(h.address) ?? null }));
}

/** Gap-Scan eines HD-Kontos (Empfang + Wechselgeld). Gibt nur BENUTZTE Adressen zurück. */
export async function scanAccount(
  mnemonic: string,
  passphrase: string,
  base: string,
  gap = GAP_LIMIT_RECEIVE,
  gapChange = GAP_LIMIT_CHANGE,
  onProgress?: (checked: number) => void
): Promise<ScanHit[]> {
  const derive: Derive = (p) => deriveAddress(mnemonic, p, passphrase);
  let a = 0;
  let b = 0;
  const [recv, change] = await Promise.all([
    scanChain(derive, base, 0, gap, fetchAddressesUsed, MAX_SCAN_ADDRESSES, (n) => { a = n; onProgress?.(a + b); }),
    scanChain(derive, base, 1, gapChange, fetchAddressesUsed, MAX_SCAN_ADDRESSES, (n) => { b = n; onProgress?.(a + b); }),
  ]);
  return addBalances([...recv, ...change]);
}

/** Feste Liste bekannter Pfade (Auto-Scan), per Bulk-Abfrage. Gibt ALLE Pfade zurück. */
export async function scanMode1(mnemonic: string, passphrase = ''): Promise<ScanHit[]> {
  const rows: ScanHit[] = [];
  const seen = new Set<string>();
  SCAN_PATHS.forEach((path, index) => {
    const address = deriveAddress(mnemonic, path, passphrase);
    if (seen.has(address)) return;
    seen.add(address);
    rows.push({ index, path, address, sats: null });
  });
  const used = await fetchAddressesUsed(rows.map((r) => r.address));
  const withUse = rows.map((r) => ({ ...r, txCount: used.get(r.address) ?? 0 }));
  const usedRows = withUse.filter((r) => (r.txCount ?? 0) > 0);
  const bal = usedRows.length ? await fetchBalancesBulk(usedRows.map((r) => r.address)) : new Map<string, number>();
  return withUse.map((r) => ({ ...r, sats: (r.txCount ?? 0) > 0 ? bal.get(r.address) ?? null : 0 }));
}

/** HD-Scan für eine Wallet-Vorlage mit Gap-Limit (vorher fest 130 Adressen, nur Empfang). */
export async function scanHd(
  mnemonic: string,
  passphrase = '',
  preset = 'centi',
  gap = GAP_LIMIT_RECEIVE,
  onProgress?: (checked: number) => void
): Promise<ScanHit[]> {
  const base = accountBaseForPreset(preset);
  if (!base) {
    const path = preset === 'handcash' ? "m/0'" : 'kallubi';
    const address = deriveAddress(mnemonic, path, passphrase);
    const used = await fetchAddressesUsed([address]);
    const hit: ScanHit = { index: 0, path, address, sats: null, txCount: used.get(address) ?? 0 };
    return addBalances([hit]);
  }
  return scanAccount(mnemonic, passphrase, base, gap, Math.max(GAP_LIMIT_CHANGE, gap), onProgress);
}

export type DerivationChoice = 'bip44' | 'kallubi' | 'both' | 'none';

/** Reine Entscheidungslogik für den Seed-Import. */
export function chooseDerivation(bip44Used: boolean, kallubiUsed: boolean): DerivationChoice {
  if (bip44Used && kallubiUsed) return 'both';
  if (kallubiUsed) return 'kallubi';
  if (bip44Used) return 'bip44';
  return 'none';
}

/**
 * Beim Seed-Import automatisch prüfen: BIP44 (m/44'/0'/0', Gap-Scan) und Kallubi-Modus.
 * Gibt alle benutzten Adressen zurück + die Entscheidung.
 */
export async function detectDerivation(
  mnemonic: string,
  passphrase = '',
  gap = GAP_LIMIT_RECEIVE
): Promise<{ choice: DerivationChoice; hits: ScanHit[] }> {
  const kallubiAddr = deriveAddress(mnemonic, 'kallubi', passphrase);
  const [bip, kUsed] = await Promise.all([
    scanAccount(mnemonic, passphrase, "m/44'/0'/0'", gap, Math.max(GAP_LIMIT_CHANGE, gap)),
    fetchAddressesUsed([kallubiAddr]),
  ]);
  const kCount = kUsed.get(kallubiAddr) ?? 0;
  const hits = [...bip];
  if (kCount > 0) hits.push(...(await addBalances([{ index: 0, path: 'kallubi', address: kallubiAddr, sats: null, txCount: kCount }])));
  return { choice: chooseDerivation(bip.length > 0, kCount > 0), hits };
}

export function pickBestPath(hits: ScanHit[]): ScanHit | undefined {
  const funded = hits.filter((h) => (h.sats ?? 0) > 0);
  if (funded.length) return funded.reduce((a, b) => ((b.sats ?? 0) > (a.sats ?? 0) ? b : a));
  const used = hits.filter((h) => (h.txCount ?? 0) > 0);
  return used[0] ?? hits[0];
}
