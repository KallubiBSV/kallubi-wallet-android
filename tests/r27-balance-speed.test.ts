/**
 * Nachtrag 9 (gleich wie Desktop tests/r27-balance-speed.test.js): „Saldo unbekannt“ durch Datendienst-Limit (HTTP 429).
 *  - EIN gemeinsamer Takt für alle Datendienst-Anfragen (≤ ~3/s), 429 → Retry-After bzw. 1/2/4/8 s, Pause gilt für ALLE
 *  - letzter vollständiger Stand wird (nur zur Anzeige) gemerkt; Senden/Max holen immer frisch
 *  - UTXO-Listen werden für die Anzeige wiederverwendet, wenn der Saldo gleich blieb
 * Ohne Netz: fetch ist eine Attrappe. Test-Seed = öffentlicher BIP39-Testvektor (kein echtes Geld).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P2PKH, PrivateKey, Transaction } from '@bsv/sdk';
import { _woc429, fetchWithTimeout, retryAfterMs } from '../src/services/chain';
import { WOC_MIN_INTERVAL_MS, RATE_BACKOFF_MS, RATE_RETRY_AFTER_MAX_MS } from '../src/config/wallet';
import { LASTGOOD_MAX_MS, loadLastBal, removeLastBal, sanitizeBal, sanitizeBalMap, saveLastBal, setBalBackend } from '../src/services/balanceStore';
import { clearFundsSession, collectFunds } from '../src/services/walletFunds';
import { setChangeBackend } from '../src/services/changeStore';
import { clearPending } from '../src/services/pending';
import { DEFAULT_PATH, deriveAddress } from '../src/services/wallet';
import type { WalletCtx } from '../src/services/hdChange';

const WOC = 'https://api.whatsonchain.com/v1/bsv/main/chain/info';
const hdrs = (h: Record<string, string>) => ({ get: (k: string) => h[k.toLowerCase()] ?? null });
const resetPacer = () => { _woc429.nextAt = 0; _woc429.pauseUntil = 0; };

test('N9 Konstanten gleich wie Desktop: 350 ms Takt, 1/2/4/8 s Backoff, Retry-After höchstens 30 s, Tresor-Stand höchstens 10 min', () => {
  assert.equal(WOC_MIN_INTERVAL_MS, 350);
  assert.deepEqual([...RATE_BACKOFF_MS], [1000, 2000, 4000, 8000]);
  assert.equal(RATE_RETRY_AFTER_MAX_MS, 30000);
  assert.equal(LASTGOOD_MAX_MS, 10 * 60 * 1000);
});

test('N9 retryAfterMs: Sekunden und HTTP-Datum, begrenzt auf 0,5…30 s, Unsinn → null', () => {
  const now = Date.parse('2026-11-30T12:00:00Z');
  assert.equal(retryAfterMs({ headers: hdrs({ 'retry-after': '2' }) }, now), 2000);
  assert.equal(retryAfterMs({ headers: hdrs({ 'retry-after': '0' }) }, now), 500);
  assert.equal(retryAfterMs({ headers: hdrs({ 'retry-after': '99999' }) }, now), 30000);
  assert.equal(retryAfterMs({ headers: hdrs({ 'retry-after': 'Mon, 30 Nov 2026 12:00:05 GMT' }) }, now), 5000);
  assert.equal(retryAfterMs({ headers: hdrs({ 'retry-after': 'abc' }) }, now), null);
  assert.equal(retryAfterMs({ headers: hdrs({}) }, now), null);
  assert.equal(retryAfterMs(null, now), null);
  assert.equal(retryAfterMs({ headers: { get: () => { throw new Error('x'); } } }, now), null);
});

test('N9 Takt: Datendienst-Anfragen kommen mit ≥ 350 ms Abstand (≤ 3/s), andere Server werden nicht gebremst', async () => {
  resetPacer();
  const times: number[] = [];
  const orig = globalThis.fetch;
  (globalThis as any).fetch = async (url: string) => { times.push(Date.now()); return new Response('{}', { status: 200 }); };
  try {
    await Promise.all([1, 2, 3, 4].map(() => fetchWithTimeout(WOC)));
    times.sort((a, b) => a - b);
    for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= WOC_MIN_INTERVAL_MS - 15, `Abstand ${times[i] - times[i - 1]} ms`);
    times.length = 0;
    const t0 = Date.now();
    await Promise.all([1, 2, 3].map(() => fetchWithTimeout('https://kallubi-bsv-explorer.de/v1/bsv/main/chain/info')));
    assert.ok(Date.now() - t0 < 300, 'eigener Server nicht im Datendienst-Takt');
  } finally {
    (globalThis as any).fetch = orig;
  }
});

test('N9 429 mit Retry-After: gewartet, erneut versucht, Erfolg; die Pause gilt auch für gleichzeitige Anfragen', async () => {
  resetPacer();
  let n = 0;
  const seen: number[] = [];
  const orig = globalThis.fetch;
  (globalThis as any).fetch = async () => {
    n++; seen.push(Date.now());
    if (n === 1) return new Response('rate limited', { status: 429, headers: { 'Retry-After': '1' } });
    return new Response('{"ok":1}', { status: 200 });
  };
  try {
    const t0 = Date.now();
    const [a, b] = await Promise.all([fetchWithTimeout(WOC), (async () => { await new Promise((r) => setTimeout(r, 50)); return fetchWithTimeout(WOC); })()]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.ok(Date.now() - t0 >= 950, 'Retry-After 1 s befolgt');
    assert.ok(seen[1] - seen[0] >= 950, 'auch die zweite Anfrage wartete die gemeinsame Pause ab');
    assert.equal(n, 3);
  } finally {
    (globalThis as any).fetch = orig;
  }
});

test('N9 429 dauerhaft: nach 4 Wiederholungen kommt 429 zurück (kein endloses Hängen)', async () => {
  resetPacer();
  let n = 0;
  const orig = globalThis.fetch;
  (globalThis as any).fetch = async () => { n++; return new Response('x', { status: 429, headers: { 'Retry-After': '0' } }); };
  try {
    const r = await fetchWithTimeout(WOC);
    assert.equal(r.status, 429);
    assert.equal(n, 1 + RATE_BACKOFF_MS.length);
  } finally {
    (globalThis as any).fetch = orig;
    resetPacer();
  }
});

test('N9 gemerkter Stand: nur gültige Werte, eigener Schlüssel, Laden/Speichern/Löschen, kaputter Speicher → nichts', async () => {
  assert.deepEqual(sanitizeBal({ sats: 103_500_000, at: 1764500000000 }), { sats: 103_500_000, at: 1764500000000 });
  for (const bad of [null, [], 'x', { sats: -1, at: 1 }, { sats: 1.5, at: 1 }, { sats: 22e14, at: 1 }, { sats: 1, at: 0 }, { sats: '5', at: 1 }]) assert.equal(sanitizeBal(bad), null);
  assert.deepEqual(sanitizeBalMap({ 'w_ok': { sats: 1, at: 2 }, '../x': { sats: 1, at: 2 }, w_bad: { sats: -5, at: 2 } }), { w_ok: { sats: 1, at: 2 } });
  assert.deepEqual(sanitizeBalMap([1, 2]), {});
  const m = new Map<string, string>();
  setBalBackend({ get: async (k) => m.get(k) ?? null, set: async (k, v) => void m.set(k, v) });
  try {
    assert.equal(await loadLastBal('w_a'), null);
    await saveLastBal('w_a', 1000, 5000);
    await saveLastBal('w_b', 7, 6000);
    assert.deepEqual([...m.keys()], ['kallubi_lastbal_v1'], 'nur EIN eigener Schlüssel, die Wallet-Liste bleibt unberührt');
    assert.ok(!/mnemonic|seed|priv|wif/i.test(m.get('kallubi_lastbal_v1')!), 'nur Betrag + Zeit');
    assert.deepEqual(await loadLastBal('w_a'), { sats: 1000, at: 5000 });
    await assert.rejects(saveLastBal('w_a', -1, 5000));
    await removeLastBal('w_a');
    assert.equal(await loadLastBal('w_a'), null);
    assert.deepEqual(await loadLastBal('w_b'), { sats: 7, at: 6000 });
    m.set('kallubi_lastbal_v1', '{kaputt');
    assert.equal(await loadLastBal('w_b'), null);
  } finally {
    setBalBackend(null);
  }
});

const SEED = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const ME = deriveAddress(SEED, DEFAULT_PATH, '', 'main');
const CTX: WalletCtx = { mnemonic: SEED, passphrase: '', path: DEFAULT_PATH, address: ME, net: 'main' };
const CHG0 = deriveAddress(SEED, "m/44'/0'/0'/1/0", '', 'main'); // benutztes Wechselgeld → mehrere Adressen (Sammel-Saldo)

test('N9 UTXO-Listen: Anzeige nutzt sie wieder (Saldo gleich), Senden (strict/fresh) holt IMMER frisch; gleiches Ergebnis', async () => {
  resetPacer();
  const cs = new Map<string, string>();
  setChangeBackend({ get: async (k) => cs.get(k) ?? null, set: async (k, v) => void cs.set(k, v) });
  clearFundsSession(); clearPending();
  const tx = new Transaction();
  tx.addInput({ sourceTXID: '11'.repeat(32), sourceOutputIndex: 0, unlockingScript: new P2PKH().lock(PrivateKey.fromRandom().toAddress()), sequence: 0xffffffff });
  tx.addOutput({ lockingScript: new P2PKH().lock(ME), satoshis: 250_000 });
  tx.addOutput({ lockingScript: new P2PKH().lock(CHG0), satoshis: 50_000 });
  const id = tx.id('hex') as string;
  let unspentCalls = 0;
  const json = (d: unknown) => new Response(JSON.stringify(d), { status: 200 });
  const orig = globalThis.fetch;
  (globalThis as any).fetch = async (url: string, init?: any) => {
    const addrs = (): string[] => JSON.parse(init.body).addresses;
    let m: RegExpMatchArray | null;
    if (url.endsWith('/addresses/history/all')) return json(addrs().map((address) => ({ address, confirmed: { result: address === ME || address === CHG0 ? [{ tx_hash: id, height: 1 }] : [] }, unconfirmed: { result: [] } })));
    if (url.endsWith('/addresses/confirmed/balance')) return json(addrs().map((address) => ({ address, confirmed: address === ME ? 250_000 : address === CHG0 ? 50_000 : 0 })));
    if (url.endsWith('/addresses/unconfirmed/balance')) return json(addrs().map((address) => ({ address, unconfirmed: 0 })));
    if ((m = url.match(/\/address\/([^/]+)\/unspent\/all/))) { unspentCalls++; return json({ result: m[1] === ME ? [{ tx_hash: id, tx_pos: 0, value: 250_000, height: 900000 }] : m[1] === CHG0 ? [{ tx_hash: id, tx_pos: 1, value: 50_000, height: 900000 }] : [] }); }
    if (url.endsWith('/txs/hex')) return json(JSON.parse(init.body).txids.map((t: string) => ({ txid: t, hex: tx.toHex() })));
    if ((m = url.match(/\/tx\/([0-9a-f]{64})\/hex$/))) return new Response(tx.toHex(), { status: 200 });
    return new Response('nf', { status: 404 });
  };
  try {
    const a = await collectFunds(CTX);
    assert.equal(a.sats, 300_000);
    const first = unspentCalls;
    assert.equal(first, 2, 'beide Adressen mit Guthaben');
    const b = await collectFunds(CTX);
    assert.equal(b.sats, 300_000);
    assert.equal(unspentCalls, first, 'Anzeige: UTXO-Liste wiederverwendet');
    const c = await collectFunds(CTX, { strict: true });
    assert.equal(c.sats, 300_000);
    assert.equal(unspentCalls, first + 2, 'Senden: frisch geholt');
    const d = await collectFunds(CTX, { fresh: true });
    assert.equal(d.sats, 300_000);
    assert.equal(unspentCalls, first + 4, 'fresh: frisch geholt');
  } finally {
    (globalThis as any).fetch = orig;
    clearFundsSession();
  }
});

test('N9 Quelltext-Parität: Übersicht behält den letzten Stand, „unbekannt“ nur ohne Stand; Tresor nimmt alten Stand höchstens 10 min', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require('fs');
  const ctx = fs.readFileSync(require.resolve('../src/context/WalletContext.tsx'), 'utf8');
  assert.match(ctx, /lg && lg\.wid === session\.wallet\.id\) \{ setSats\(lg\.sats\)/);
  assert.match(ctx, /loadLastBal\(wid\)/);
  assert.match(ctx, /removeLastBal\(id\)/);
  const ov = fs.readFileSync(require.resolve('../src/app/(tabs)/overview.tsx'), 'utf8');
  assert.match(ov, /spendable == null && !loading && error/);
  assert.match(ov, /ov-bal-stamp/);
  const tl = fs.readFileSync(require.resolve('../src/app/(tabs)/timelock.tsx'), 'utf8');
  assert.match(tl, /now - balAt > LASTGOOD_MAX_MS/);
  const fp = fs.readFileSync(require.resolve('../src/services/feePlan.ts'), 'utf8');
  assert.match(fp, /fresh: ?true/);
});
