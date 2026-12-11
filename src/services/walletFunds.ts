/**
 * r4 (Runde 4): Guthaben + ausgebbare Münzen einer Wallet über ALLE eigenen Adressen:
 * die Wallet-Adresse (Empfang) UND die vergebenen Wechselgeld-Adressen der Kette …/1/i (siehe hdChange.ts).
 * Wallets ohne HD-Kette (WIF, Kallubi-Original, Einzel-Pfade) verhalten sich wie bisher (nur die eine Adresse).
 *
 * Fehler → Fehler (nie stillschweigend 0): die Oberfläche zeigt dann „Saldo unbekannt“.
 * Abruf sparsam (Datendienst: 3 Anfragen/Sekunde): Salden aller Adressen in Bulk (20 je Anfrage), UTXO-Listen nur für Adressen mit Guthaben
 * oder lokalem Eintrag. Die Wechselgeld-Kette wird je Sitzung EINMAL mit Gap-Suche durchsucht (und bei jedem Senden frisch);
 * danach genügen Zähler + Sitzungswissen.
 */
import { applyPendingToUtxos, hasPendingFor, pendingCount } from './pending';
import { fetchAddressUtxos, fetchAddressUtxosRaw, fetchAddressesUsed, fetchBalancesBulk, mapLimit, Utxo } from './chain';
import { bumpChange, loadChange, repairChange } from './changeStore';
import { chainView, changePath, clearDeriverCache, discoverUsedMax, getDeriver, MAX_CHANGE_INDEX, nextIndex, CHANGE_GAP, type WalletCtx } from './hdChange';
import { accountBaseFromPath } from './scan';
import { scanStream, withRetry, type Family } from './restore';
import { GAP_LIMIT_CHANGE, GAP_LIMIT_RECEIVE, MAX_CONCURRENT_REQUESTS, MAX_SCAN_ADDRESSES } from '../config/wallet';

export type Coin = Utxo & { address: string; path: string };
export type FundSource = { address: string; path: string; utxos: Utxo[]; sats: number };
export type ChangeInfo = {
  base: string;
  chainId: string;
  /** gespeicherter Zähler (Absicherung) */
  persisted: number;
  /** höchster benutzter Index laut Kette (-1 = keiner) */
  usedMax: number;
  /** alle bisher vergebenen Wechselgeld-Adressen 0…Frontier-1 */
  addresses: string[];
};
/** found = r24: bei der Konto-Suche NEU gefundene Pfade (noch nicht in extraPaths) – der Aufrufer merkt sie dauerhaft (knownPaths). */
export type Funds = { sats: number; sources: FundSource[]; coins: Coin[]; change: ChangeInfo | null; found: string[] };

/** Je Sitzung: höchster benutzter Index je Kette (Kennung → Index). Beim Sperren geleert. */
const knownUsed = new Map<string, number>();
/** r24: je Sitzung: Treffer der Konto-Suche je Konto (Kennung = Adresse von <Konto>/0/0 → Pfade). Beim Sperren geleert. */
const accountHits = new Map<string, string[]>();
/**
 * Nachtrag 9 (gleich wie Desktop wallet-sweep.cjs): UTXO-Listen je Sitzung (öffentlich, ohne Schlüssel) – nur für die ANZEIGE wiederverwendet,
 * wenn der Saldo der Adresse gleich blieb, nichts lokal offen ist und sie höchstens UTXO_REUSE_MS alt ist. Senden (strict) holt immer frisch.
 */
export const UTXO_REUSE_MS = 3 * 60 * 1000;
const utxoMemo = new Map<string, { sats: number; at: number; raw: Utxo[] }>();
export function clearFundsSession(): void {
  knownUsed.clear();
  accountHits.clear();
  utxoMemo.clear();
  clearDeriverCache();
}

/** Zähler einer Kette hinter `index` setzen (Sitzungswissen sofort, Platte best effort). Nach einem Senden, das angekommen sein KÖNNTE. */
export async function noteChangeUsed(chainId: string, index: number): Promise<void> {
  knownUsed.set(chainId, Math.max(knownUsed.get(chainId) ?? -1, index));
  await bumpChange(chainId, index + 1).catch(() => {});
}

/** r22: wie viele gemerkte Pfade höchstens (wie Desktop knownPaths) */
export const MAX_EXTRA_PATHS = 2000;
const EXTRA_PATH_RE = /^(kallubi|m(\/\d{1,10}'?){1,8})$/;

/**
 * r22: gemerkte Pfade (Wiederherstellung über mehrere Pfade/Arten) → Adressen, IMMER neu aus dem Seed abgeleitet.
 * Ein veränderter Datensatz kann so nie eine fremde Adresse einschleusen. WIF-Wallets haben keine weiteren Pfade.
 */
export function extraAddresses(ctx: WalletCtx): { address: string; path: string }[] {
  const list = Array.isArray(ctx.extraPaths) ? ctx.extraPaths : [];
  if (!list.length || !ctx.mnemonic || ctx.path === 'wif') return [];
  const d = getDeriver(ctx.mnemonic, ctx.passphrase ?? '', ctx.net);
  const out: { address: string; path: string }[] = [];
  for (const p of list.slice(0, MAX_EXTRA_PATHS)) {
    if (typeof p !== 'string' || !EXTRA_PATH_RE.test(p)) continue;
    try { out.push({ address: d.address(p), path: p }); } catch { /* ungültiger Pfad → ignorieren */ }
  }
  return out;
}

/** r24: Standard-Konto, das Desktop immer mitsucht (wallet-scan.cjs BIP44_ACCOUNT). */
export const BIP44_ACCOUNT = "m/44'/0'/0'";

/** r24: Konten, die bei jedem Laden neu durchsucht werden – GLEICHE Regel wie Desktop wallet-sweep.cjs accountBases. */
export function accountBases(ctx: WalletCtx): string[] {
  if (!ctx.mnemonic || ctx.path === 'wif') return [];
  const set = new Set<string>([BIP44_ACCOUNT]);
  const own = accountBaseFromPath(ctx.path);
  if (own) set.add(own);
  for (const p of Array.isArray(ctx.extraPaths) ? ctx.extraPaths.slice(0, MAX_EXTRA_PATHS) : []) {
    if (typeof p !== 'string' || !EXTRA_PATH_RE.test(p)) continue;
    const b = accountBaseFromPath(p);
    if (b) set.add(b);
  }
  return Array.from(set);
}

/**
 * r24 (Kallubi 12:32 „sicher und gleich“): Gap-Suche je Konto wie Desktop fundsForSession (Empfang Lücke 20, Wechselgeld Lücke 20).
 * Je Sitzung einmal, bei jedem Senden (discover) frisch. Netzfehler/unvollständige Antwort → Fehler (nie als „leer“ werten).
 * Gemerkte Pfade bleiben immer zusätzlich dabei (extraAddresses) – es geht nie ein gefundener Pfad verloren.
 */
export async function discoverAccounts(ctx: WalletCtx, force = false): Promise<{ address: string; path: string }[]> {
  const bases = accountBases(ctx);
  if (!bases.length) return [];
  const d = getDeriver(ctx.mnemonic, ctx.passphrase ?? '', ctx.net);
  const isUsed = (a: string[]) => withRetry(() => fetchAddressesUsed(a));
  const out: { address: string; path: string }[] = [];
  for (const base of bases) {
    const key = d.address(base + '/0/0');
    let paths = force ? undefined : accountHits.get(key);
    if (!paths) {
      const fam: Family = { id: 'acct', label: base, base, chains: [0, 1], gap: GAP_LIMIT_RECEIVE };
      const recv = await scanStream(d, fam, 0, isUsed, () => {}, MAX_SCAN_ADDRESSES);
      const chg = await scanStream(d, { ...fam, gap: Math.max(GAP_LIMIT_CHANGE, GAP_LIMIT_RECEIVE) }, 1, isUsed, () => {}, MAX_SCAN_ADDRESSES);
      paths = [...recv, ...chg].map((h) => h.path);
      accountHits.set(key, paths);
    }
    for (const p of paths) out.push({ address: d.address(p), path: p });
  }
  return out;
}

export async function collectFunds(ctx: WalletCtx, opts: { discover?: boolean; strict?: boolean; fresh?: boolean } = {}): Promise<Funds> {
  const fresh = !!(opts.fresh || opts.strict); // Nachtrag 9: Senden = immer frische UTXO-Listen
  const view = chainView(ctx);
  const extras = extraAddresses(ctx);
  const accounts = await discoverAccounts(ctx, !!opts.discover); // r24: Konto-Suche wie Desktop
  const knownSet = new Set<string>([ctx.path, ...(Array.isArray(ctx.extraPaths) ? ctx.extraPaths : [])]);
  const found = Array.from(new Set(accounts.map((a) => a.path).filter((p) => !knownSet.has(p))));
  if (!view && !extras.length && !accounts.some((a) => a.address !== ctx.address)) {
    const utxos = await fetchAddressUtxos(ctx.address);
    const sats = utxos.reduce((s, u) => s + u.value, 0);
    const sources = utxos.length ? [{ address: ctx.address, path: ctx.path, utxos, sats }] : [];
    return { sats, sources, coins: utxos.map((u) => ({ ...u, address: ctx.address, path: ctx.path })), change: null, found };
  }
  let change: ChangeInfo | null = null;
  const all: { address: string; path: string }[] = [{ address: ctx.address, path: ctx.path }];
  if (view) {
  // 1) Zähler (Lesefehler: beim Senden streng = Abbruch, sonst nur das Sitzungswissen)
  let persisted = 0;
  try {
    persisted = (await loadChange())[view.chainId] ?? 0;
  } catch (e) {
    if (opts.strict) {
      // beschädigt: sichern + leer neu beginnen (die Kette bestimmt die nächste Adresse); nicht schreibbar → Abbruch
      try { await repairChange(); } catch { throw new Error('Wechselgeld-Zähler nicht lesbar – Senden abgebrochen'); }
      persisted = 0;
    }
  }
  // 2) Kette: je Sitzung einmal, bei jedem Senden frisch (Gap-Suche über …/1/i; Netzfehler → Fehler)
  let usedMax = knownUsed.get(view.chainId) ?? -1;
  if (opts.discover || !knownUsed.has(view.chainId)) {
    const found = await discoverUsedMax(view, fetchAddressesUsed);
    usedMax = Math.max(usedMax, found);
    knownUsed.set(view.chainId, usedMax);
  }
  if (usedMax + 1 > persisted) bumpChange(view.chainId, usedMax + 1).catch(() => {}); // Zähler an die Kette angleichen (nur erhöhen)
  // 3) Kandidaten: alle vergebenen Wechselgeld-Adressen (auch hinter einer Lücke) + Empfangsadresse
  let pendingMax = -1;
  const top = Math.min(MAX_CHANGE_INDEX, Math.max(persisted, usedMax + 1) + CHANGE_GAP);
  if (pendingCount() > 0) for (let i = 0; i < top; i++) if (hasPendingFor(view.addr(i))) pendingMax = i;
  const frontier = Math.min(MAX_CHANGE_INDEX, nextIndex(persisted, usedMax, pendingMax));
  const addresses: string[] = [];
  for (let i = 0; i < frontier; i++) addresses.push(view.addr(i));
  change = { base: view.base, chainId: view.chainId, persisted, usedMax, addresses };
  all.push(...addresses.map((a, i) => ({ address: a, path: changePath(view.base, i) })));
  }
  all.push(...extras); // r22: alle beim Wiederherstellen gefundenen Adressen (andere Arten/Konten/Ketten)
  all.push(...accounts); // r24: Treffer der Konto-Suche (wie Desktop)
  const uniq = all.filter((x, i) => all.findIndex((y) => y.address === x.address) === i);
  let balances: Map<string, number> | null = null;
  if (uniq.length > 1) balances = await fetchBalancesBulk(uniq.map((x) => x.address));
  // Nachtrag 9: UTXO-Listen parallel (vorher eine nach der anderen; Takt/Limit regelt chain.ts), Reihenfolge bleibt die der Kandidaten
  const todo = uniq.filter((a) => !(balances && (balances.get(a.address) ?? 0) === 0 && !hasPendingFor(a.address)));
  const got = await mapLimit(todo, MAX_CONCURRENT_REQUESTS, async (a) => {
    const bal = balances ? balances.get(a.address) ?? 0 : -1;
    const hit = utxoMemo.get(a.address);
    let raw: Utxo[];
    if (!fresh && balances && hit && hit.sats === bal && Date.now() - hit.at <= UTXO_REUSE_MS && !hasPendingFor(a.address)) raw = hit.raw;
    else {
      raw = await fetchAddressUtxosRaw(a.address);
      if (balances) utxoMemo.set(a.address, { sats: bal, at: Date.now(), raw });
    }
    return applyPendingToUtxos(a.address, raw);
  });
  const sources: FundSource[] = [];
  todo.forEach((a, i) => {
    const utxos = got[i] as Utxo[];
    const sats = utxos.reduce((s, u) => s + u.value, 0);
    if (sats > 0) sources.push({ address: a.address, path: a.path, utxos, sats });
  });
  const sats = sources.reduce((s, x) => s + x.sats, 0);
  const coins: Coin[] = sources.flatMap((s) => s.utxos.map((u) => ({ ...u, address: s.address, path: s.path })));
  return { sats, sources, coins, change, found };
}

/**
 * Alle eigenen Adressen (Empfang + vergebene Wechselgeld-Adressen) für den Verlauf. Ist die Kette in dieser Sitzung noch nicht durchsucht,
 * wird das zuerst nachgeholt (sonst würde das Wechselgeld einer Sendung im Verlauf als „gesendet“ gezählt). Netzfehler → Fehler.
 */
export async function ownAddresses(ctx: WalletCtx): Promise<string[]> {
  const view = chainView(ctx);
  const extras = [...extraAddresses(ctx), ...(await discoverAccounts(ctx))].map((x) => x.address); // r24: auch Konto-Suche
  if (!view) return [ctx.address, ...extras].filter((a, i, l) => l.indexOf(a) === i);
  let persisted = 0;
  try {
    persisted = (await loadChange())[view.chainId] ?? 0;
  } catch { /* nur Sitzungswissen + Kette */ }
  if (!knownUsed.has(view.chainId)) {
    const found = await discoverUsedMax(view, fetchAddressesUsed);
    knownUsed.set(view.chainId, Math.max(found, knownUsed.get(view.chainId) ?? -1));
  }
  const n = Math.min(MAX_CHANGE_INDEX, nextIndex(persisted, knownUsed.get(view.chainId) ?? -1, -1));
  const out = [ctx.address];
  for (let i = 0; i < n; i++) out.push(view.addr(i));
  out.push(...extras);
  return out.filter((a, i) => out.indexOf(a) === i);
}

/**
 * Owner-OK B2 (3.12.): eigene Adressen OHNE Netz – für die Prüfung des Rückerstattungsfelds beim Tausch.
 * Empfang, gemerkte Pfade, in dieser Sitzung gefundene Konto-Pfade, Wechselgeld bis zum gespeicherten Stand (mindestens die
 * ersten CHANGE_GAP) und die ersten Adressen der Standard-Konten. Alles neu aus dem Seed abgeleitet.
 */
export async function ownAddressesLocal(ctx: WalletCtx, gap = CHANGE_GAP): Promise<string[]> {
  const out: string[] = [ctx.address];
  try { out.push(...extraAddresses(ctx).map((x) => x.address)); } catch { /* weiter */ }
  if (ctx.mnemonic && ctx.path !== 'wif') {
    try {
      const d = getDeriver(ctx.mnemonic, ctx.passphrase ?? '', ctx.net);
      for (const base of accountBases(ctx)) {
        for (const p of accountHits.get(d.address(base + '/0/0')) ?? []) out.push(d.address(p));
        for (let i = 0; i < gap; i++) { out.push(d.address(`${base}/0/${i}`)); out.push(d.address(`${base}/1/${i}`)); }
      }
    } catch { /* weiter */ }
  }
  const view = chainView(ctx);
  if (view) {
    let persisted = 0;
    try { persisted = (await loadChange())[view.chainId] ?? 0; } catch { /* nur Sitzungswissen */ }
    const n = Math.min(MAX_CHANGE_INDEX, Math.max(gap, nextIndex(persisted, knownUsed.get(view.chainId) ?? -1, -1) + gap));
    for (let i = 0; i < n; i++) { try { out.push(view.addr(i)); } catch { break; } }
  }
  return out.filter((a, i) => !!a && out.indexOf(a) === i);
}
