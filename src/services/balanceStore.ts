/**
 * Nachtrag 9 (gleich wie Desktop: verschlüsselte Nutzerdaten „bal“): zuletzt VOLLSTÄNDIG geladenes Guthaben je Wallet { sats, at },
 * nur damit die Übersicht beim Entsperren sofort etwas zeigt („Stand: hh:mm – wird aktualisiert“). Reine Anzeige: Senden und Max
 * rechnen nie damit. Liegt im verschlüsselten Geräte-Speicher (SecureStore/Android-Keystore) unter einem EIGENEN Schlüssel –
 * die Wallet-Liste wird dafür nie neu geschrieben.
 */
const KEY = 'kallubi_lastbal_v1';
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const MAX_WALLETS = 40;
const MAX_SATS = 21e14;

export type LastBal = { sats: number; at: number };
export type LastBalMap = Record<string, LastBal>;

export function sanitizeBal(b: unknown): LastBal | null {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
  const x = b as Record<string, unknown>;
  if (!Number.isSafeInteger(x.sats) || (x.sats as number) < 0 || (x.sats as number) > MAX_SATS) return null;
  if (!Number.isSafeInteger(x.at) || (x.at as number) <= 0 || (x.at as number) > 8.64e15) return null;
  return { sats: x.sats as number, at: x.at as number };
}
export function sanitizeBalMap(v: unknown): LastBalMap {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: LastBalMap = {};
  let n = 0;
  for (const k of Object.keys(v as object)) {
    const b = sanitizeBal((v as Record<string, unknown>)[k]);
    if (!ID_RE.test(k) || !b) continue;
    out[k] = b;
    if (++n >= MAX_WALLETS) break;
  }
  return out;
}

export type RawStore = { get(k: string): Promise<string | null>; set(k: string, v: string): Promise<void> };
let backend: RawStore | null = null;
export function setBalBackend(b: RawStore | null): void {
  backend = b;
}
function store(): RawStore {
  if (backend) return backend;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Platform } = require('react-native');
  if (Platform.OS === 'web') {
    return { get: async (k) => globalThis.localStorage?.getItem(k) ?? null, set: async (k, v) => void globalThis.localStorage?.setItem(k, v) };
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const SecureStore = require('expo-secure-store');
  return { get: (k) => SecureStore.getItemAsync(k), set: (k, v) => SecureStore.setItemAsync(k, v) };
}
async function readAll(): Promise<LastBalMap> {
  try {
    const raw = await store().get(KEY);
    return raw ? sanitizeBalMap(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}
/** Gemerkten Stand einer Wallet lesen (Fehler → null; reine Anzeige). */
export async function loadLastBal(walletId: string): Promise<LastBal | null> {
  if (!ID_RE.test(String(walletId))) return null;
  return (await readAll())[walletId] ?? null;
}
/** Stand merken (nur nach einem VOLLSTÄNDIGEN Abruf). */
export async function saveLastBal(walletId: string, sats: number, at: number): Promise<void> {
  const b = sanitizeBal({ sats, at });
  if (!b || !ID_RE.test(String(walletId))) throw new Error('Ungültiger Saldo-Stand');
  const all = await readAll();
  all[walletId] = b;
  const keys = Object.keys(all);
  // älteste zuerst entfernen, wenn zu viele
  if (keys.length > MAX_WALLETS) keys.sort((a, c) => all[a].at - all[c].at).slice(0, keys.length - MAX_WALLETS).forEach((k) => delete all[k]);
  await store().set(KEY, JSON.stringify(all));
}
/** Wallet gelöscht → ihren Stand entfernen. */
export async function removeLastBal(walletId: string): Promise<void> {
  const all = await readAll();
  if (!(walletId in all)) return;
  delete all[walletId];
  await store().set(KEY, JSON.stringify(all));
}
/** Nachtrag 9: wie lange ein alter Stand für den Tresor noch gilt (gleich wie Desktop LASTGOOD_MAX_MS). */
export const LASTGOOD_MAX_MS = 10 * 60 * 1000;
