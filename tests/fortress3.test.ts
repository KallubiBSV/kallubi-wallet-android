/**
 * Runde 3 (Festung): Regressionstests für alle neuen Funde. Kein Netz (Server wird simuliert), nur der öffentliche Test-Seed.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ed25519 } from '@noble/curves/ed25519.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { P2PKH, PrivateKey, Transaction } from '@bsv/sdk';
import { cleanText } from '../src/services/textClean';
import { parsePaymentUri, parseScanData, MAX_QR_CHARS } from '../src/services/bip21';
import { classifyBroadcastReply, BroadcastUncertainError, broadcastTx, parseUnspentResponse, resolveUncertainBroadcast, txIsKnown, MAX_SATS, fetchBalancesBulk } from '../src/services/chain';
import { verifyBuiltTx, isValidAddress } from '../src/services/send';
import { decryptSeed, encryptSeed } from '../src/services/crypto';
import { makePin, KV } from '../src/services/pinCore';
import { makeThrottle, delayForFailures, BASE_DELAY_MS, MAX_DELAY_MS } from '../src/services/unlockThrottle';
import { assertRecordMatchesSecret } from '../src/services/walletRecord';
import { deriveAddress, DEFAULT_PATH } from '../src/services/wallet';
import * as U from '../src/services/update';
import { UPDATE_HOST } from '../src/config/update';
import { saveBackupToFolder, SafLike } from '../src/services/saveBackup';
import { cleanName } from '../src/services/addressbook';
import { validateVault } from '../src/services/vault';
import { errText } from '../src/i18n/errors';

const SEED = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const ME = deriveAddress(SEED, DEFAULT_PATH);
const OTHER = '189MEqJABnQTih5L5vdk2pKGmvALBdvgp6';
const EVIL = '1BitcoinEaterAddressDontSendf59kuE';

/* ---------- Text: Bidi / Nullbreite / Steuerzeichen ---------- */
test('R3-1 cleanText: Bidi-, Nullbreit- und Steuerzeichen raus (Adress-/Betrags-Verschleierung)', () => {
  assert.equal(cleanText('Pay\u202E 1evil\u202C me'), 'Pay 1evil me');
  assert.equal(cleanText('a\u200bb\u2066c\u2069d\ufeffe'), 'a b c d e');
  assert.equal(cleanText('x\u0000\u001f\u007f\u009fy'), 'x y');
  assert.equal(cleanText('  viel   Platz '), 'viel Platz');
  assert.equal(cleanText('x'.repeat(200), 40).length, 40);
  assert.equal(cleanText(null), '');
});
test('R3-1 Label/Nachricht im Zahlungs-QR, Kontakt- und Tresor-Namen laufen durch cleanText', () => {
  const pr = parsePaymentUri(`bitcoin:${OTHER}?label=${encodeURIComponent('Shop\u202Etxt.exe')}&message=${encodeURIComponent('a\u200bb')}`);
  assert.equal(pr.label, 'Shop txt.exe');
  assert.equal(pr.message, 'a b');
  assert.equal(cleanName('Mama\u202E 1abc'), 'Mama 1abc');
  const v = validateVault({ name: 'Urlaub\u202Efdp', sats: 5000, unlockUnix: Math.floor(Date.now() / 1000) + 90 * 86400 }, 100000);
  assert.ok(!/[\u202e]/.test(v.name));
});

/* ---------- QR / BIP21 ---------- */
test('R3-2 QR: doppelte Parameter (zwei amount) → abgelehnt', () => {
  assert.throws(() => parsePaymentUri(`bitcoin:${OTHER}?amount=1&amount=0.0001`));
  assert.throws(() => parsePaymentUri(`bitcoin:${OTHER}?label=a&LABEL=b`));
  assert.equal(parsePaymentUri(`bitcoin:${OTHER}?amount=0.5&label=x`).amountSats, 50_000_000);
});
test('R3-2 QR: übergroßer Inhalt → abgelehnt', () => {
  assert.throws(() => parsePaymentUri(`bitcoin:${OTHER}?message=${'a'.repeat(MAX_QR_CHARS)}`));
});
test('R3-2 QR-Scan streng: kein „irgendeine Adresse im Text“-Rückfall mehr', () => {
  // die gängigen Täuschungen – alle müssen scheitern (früher zog ein Regex die erste Adresse heraus)
  for (const bad of [
    `Please pay ${EVIL} not ${OTHER}`,
    `https://evil.example/pay/${OTHER}`,
    `bitcoin:${OTHER}?req-unknown=1`,
    `bitcoin:${OTHER}?amount=1e3`,
    `bitcoin:${OTHER}?amount=0`,
    `${OTHER} ${EVIL}`,
    `wif:5Kb8kLf9zgWQnogidDA76MzPL6TsZZY36hWXMssSzNydYXYB9KF`,
  ]) assert.throws(() => parseScanData(bad, isValidAddress), undefined, bad);
  assert.equal(parseScanData(OTHER, isValidAddress).address, OTHER);
  assert.equal(parseScanData(`bitcoin:${OTHER}?amount=0.01`, isValidAddress).amountSats, 1_000_000);
  // Prüfsumme/Netz: gültige Form, falsche Prüfsumme
  assert.throws(() => parseScanData('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb', isValidAddress));
  assert.throws(() => parseScanData('mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn', isValidAddress)); // Testnet-Adresse im Mainnet
});

/* ---------- Server-Antworten: Saldo/UTXO-Plausibilität ---------- */
const TX = 'ab'.repeat(32);
test('R3-3 UTXO-Liste: doppelte Einträge werden nicht doppelt gezählt, widersprüchliche abgelehnt', () => {
  const r = parseUnspentResponse({ result: [{ tx_hash: TX, tx_pos: 0, value: 1000 }, { tx_hash: TX.toUpperCase(), tx_pos: 0, value: 1000 }] });
  assert.equal(r.utxos.length, 1);
  assert.throws(() => parseUnspentResponse({ result: [{ tx_hash: TX, tx_pos: 0, value: 1000 }, { tx_hash: TX, tx_pos: 0, value: 2000 }] }));
});
test('R3-3 UTXO: Betrag über 21 Mio. BSV, Bruchteile, unsichere Zahlen, riesige Position → abgelehnt', () => {
  for (const bad of [{ value: MAX_SATS + 1 }, { value: 1.5 }, { value: 2 ** 60 }, { value: -5 }, { value: 0 }, { value: true }, { value: false }, { value: 100, tx_pos: 2 ** 33 }, { value: 100, tx_pos: -1 }]) {
    assert.throws(() => parseUnspentResponse({ result: [{ tx_hash: TX, tx_pos: 0, ...bad }] }), undefined, JSON.stringify(bad));
  }
});
test('R3-3 UTXO: zu große Liste und Boolean-Betrag werden abgelehnt (Gleichstand Desktop)', () => {
  const u = { tx_hash: TX, tx_pos: 0, value: 1000 };
  assert.throws(() => parseUnspentResponse(Array(100001).fill(u)), /Unerwartete UTXO-Antwort/);
  assert.throws(() => parseUnspentResponse([u, { ...u, value: true }]));
});
test('R3-3 Saldo-Abfrage: Unsinnswerte (negativ gesamt, > 21 Mio., Bruch) → Fehler statt Anzeige', async () => {
  const mk = (conf: unknown, unconf: unknown) => {
    (globalThis as any).fetch = async (url: string) => new Response(JSON.stringify(url.includes('/unconfirmed/') ? [{ address: OTHER, unconfirmed: unconf }] : [{ address: OTHER, confirmed: conf }]), { status: 200 });
  };
  mk(1000, 500); assert.equal((await fetchBalancesBulk([OTHER])).get(OTHER), 1500);
  mk(1000, -400); assert.equal((await fetchBalancesBulk([OTHER])).get(OTHER), 600); // unbestätigt darf negativ sein (Ausgabe im Mempool)
  mk(1000, -2000); await assert.rejects(fetchBalancesBulk([OTHER]));
  mk(MAX_SATS * 2, 0); await assert.rejects(fetchBalancesBulk([OTHER]));
  mk(1.5, 0); await assert.rejects(fetchBalancesBulk([OTHER]));
  mk(-5, 10); await assert.rejects(fetchBalancesBulk([OTHER]));
});

/* ---------- Broadcast-Unsicherheit ---------- */
function signedTx(): { hex: string; id: string; srcHex: string; srcId: string; priv: PrivateKey } {
  const priv = PrivateKey.fromRandom();
  const src = new Transaction();
  src.addInput({ sourceTXID: '11'.repeat(32), sourceOutputIndex: 0, unlockingScript: new P2PKH().lock(priv.toAddress()), sequence: 0xffffffff });
  src.addOutput({ lockingScript: new P2PKH().lock(priv.toAddress()), satoshis: 100_000 });
  return { hex: '', id: '', srcHex: src.toHex(), srcId: src.id('hex') as string, priv };
}
async function buildSpend(): Promise<{ hex: string; id: string; srcId: string; fromAddr: string }> {
  const s = signedTx();
  const srcTx = Transaction.fromHex(s.srcHex);
  const tx = new Transaction();
  tx.addInput({ sourceTXID: s.srcId, sourceOutputIndex: 0, sourceTransaction: srcTx, unlockingScriptTemplate: new P2PKH().unlock(s.priv), sequence: 0xffffffff });
  tx.addOutput({ lockingScript: new P2PKH().lock(OTHER), satoshis: 30_000 });
  tx.addOutput({ lockingScript: new P2PKH().lock(s.priv.toAddress()), satoshis: 69_950 });
  await tx.sign();
  return { hex: tx.toHex(), id: tx.id('hex') as string, srcId: s.srcId, fromAddr: s.priv.toAddress() };
}

test('R3-4 Broadcast: Antworten werden richtig eingeordnet', () => {
  const id = TX;
  assert.equal(classifyBroadcastReply(true, 200, `"${id}"`, id), 'accepted');
  assert.equal(classifyBroadcastReply(true, 200, `"${'cd'.repeat(32)}"`, id), 'mismatch');
  assert.equal(classifyBroadcastReply(false, 400, '257: txn-already-known', id), 'accepted');
  assert.equal(classifyBroadcastReply(false, 400, 'txn-mempool-conflict', id), 'rejected');
  assert.equal(classifyBroadcastReply(false, 400, 'dust', id), 'rejected');
  assert.equal(classifyBroadcastReply(false, 502, '<html>Bad Gateway</html>', id), 'uncertain');
  assert.equal(classifyBroadcastReply(false, 429, '', id), 'uncertain');
  assert.equal(classifyBroadcastReply(false, 503, '', id), 'uncertain');
});
test('R3-4 Broadcast: Netzabbruch NACH dem Absenden, TX ist angekommen → Erfolg statt falscher Fehlermeldung', async () => {
  const t = await buildSpend();
  (globalThis as any).fetch = async (url: string, init?: any) => {
    if (url.endsWith('/tx/raw')) throw new Error('Network request failed');
    if (url.endsWith(`/tx/${t.id}/hex`)) return new Response(t.hex, { status: 200 });
    return new Response('nf', { status: 404 });
  };
  assert.equal(await broadcastTx(t.hex), t.id);
});
test('R3-4 Broadcast: 502 und TX unbekannt → BroadcastUncertainError mit txid (nie stilles „gesendet“)', async () => {
  const t = await buildSpend();
  (globalThis as any).fetch = async (url: string) => (url.endsWith('/tx/raw') ? new Response('bad gateway', { status: 502 }) : new Response('nf', { status: 404 }));
  await assert.rejects(resolveUncertainBroadcast(t.id, async () => { throw new Error('404'); }, 0), (e: any) => e instanceof BroadcastUncertainError && e.txid === t.id);
  assert.equal(await txIsKnown(t.id, async () => { throw new Error('x'); }), false);
});
test('R3-4 Broadcast: ein vom Server gelieferter FREMDER Roh-TX-Text zählt nicht als „bekannt“', async () => {
  const a = await buildSpend();
  const b = await buildSpend();
  assert.equal(await txIsKnown(a.id, async () => b.hex), false);
  assert.equal(await txIsKnown(a.id, async () => a.hex), true);
});
test('R3-4 Broadcast: sichere Ablehnung (400 Konflikt) wird NICHT als unklar behandelt und nicht nachgeprüft', async () => {
  const t = await buildSpend();
  let hexCalls = 0;
  (globalThis as any).fetch = async (url: string) => {
    if (url.endsWith('/tx/raw')) return new Response('txn-mempool-conflict', { status: 400 });
    hexCalls++;
    return new Response('nf', { status: 404 });
  };
  await assert.rejects(broadcastTx(t.hex), /Broadcast HTTP 400/);
  assert.equal(hexCalls, 0);
});

/* ---------- Gebaute Transaktion gegen die Bestätigung prüfen ---------- */
test('R3-5 verifyBuiltTx: passende TX ok, jede Abweichung wird abgelehnt', async () => {
  const t = await buildSpend();
  const tx = Transaction.fromHex(t.hex);
  const exp = {
    inputs: [{ txid: t.srcId, vout: 0 }],
    outputs: [
      { scriptHex: new P2PKH().lock(OTHER).toHex(), sats: 30_000 },
      { scriptHex: tx.outputs[1].lockingScript.toHex(), sats: 69_950 },
    ],
  };
  assert.doesNotThrow(() => verifyBuiltTx(t.hex, exp));
  assert.throws(() => verifyBuiltTx(t.hex, { ...exp, outputs: [{ ...exp.outputs[0], sats: 30_001 }, exp.outputs[1]] }), /Ausgang 1/);
  assert.throws(() => verifyBuiltTx(t.hex, { ...exp, outputs: [{ ...exp.outputs[0], scriptHex: new P2PKH().lock(EVIL).toHex() }, exp.outputs[1]] }), /Ausgang 1/);
  assert.throws(() => verifyBuiltTx(t.hex, { ...exp, outputs: [exp.outputs[0]] }), /Ausgänge/);
  assert.throws(() => verifyBuiltTx(t.hex, { ...exp, outputs: [exp.outputs[1], exp.outputs[0]] }), /Ausgang/);
  assert.throws(() => verifyBuiltTx(t.hex, { ...exp, inputs: [{ txid: 'cd'.repeat(32), vout: 0 }] }), /Eingang 1/);
  assert.throws(() => verifyBuiltTx(t.hex, { ...exp, inputs: [{ txid: t.srcId, vout: 1 }] }), /Eingang 1/);
  assert.throws(() => verifyBuiltTx(t.hex, { ...exp, inputs: [...exp.inputs, ...exp.inputs] }), /Eingänge/);
  assert.throws(() => verifyBuiltTx('zz', exp), /unlesbar/);
  // Version / Sperrzeit / Sequence / fehlende Signatur
  const v2 = Transaction.fromHex(t.hex); v2.version = 2;
  assert.throws(() => verifyBuiltTx(v2.toHex(), exp), /Version/);
  const lt = Transaction.fromHex(t.hex); lt.lockTime = 500_000;
  assert.throws(() => verifyBuiltTx(lt.toHex(), exp), /Sperrzeit/);
  const sq = Transaction.fromHex(t.hex); sq.inputs[0].sequence = 0;
  assert.throws(() => verifyBuiltTx(sq.toHex(), exp), /Sequence/);
  const ns = Transaction.fromHex(t.hex);
  const { UnlockingScript } = require('@bsv/sdk');
  ns.inputs[0].unlockingScript = new UnlockingScript([]);
  assert.throws(() => verifyBuiltTx(ns.toHex(), exp), /Signatur fehlt/);
});

/* ---------- Sicherungsdatei: strenges Format ---------- */
test('R3-6 Wallet-Format: Salz/IV/Hex streng, kein irreführendes „Falsches Passwort“ für kaputte Dateien', () => {
  const enc = encryptSeed(SEED, 'ein-langes-passwort-123');
  assert.equal(decryptSeed(enc, 'ein-langes-passwort-123'), SEED);
  const p = enc.split(':'); // v4:15:8:1:salt:iv:ct
  const set = (i: number, v: string) => { const q = [...p]; q[i] = v; return q.join(':'); };
  for (const bad of [set(4, p[4].slice(2)), set(4, p[4] + 'aa'), set(5, p[5].slice(2)), set(5, 'zz'.repeat(12)), set(6, p[6] + 'a'), set(6, '00'), set(6, p[6] + 'ab'.repeat(5000)), set(4, ''), set(5, '')]) {
    assert.throws(() => decryptSeed(bad, 'ein-langes-passwort-123'), /Ungültiges Wallet-Format/);
  }
  // ein verändertes Byte im Chiffretext → GCM-Tag schlägt an (Manipulation erkannt)
  const flipped = set(6, (p[6][0] === 'a' ? 'b' : 'a') + p[6].slice(1));
  assert.throws(() => decryptSeed(flipped, 'ein-langes-passwort-123'), /Falsches Passwort/);
  // v3 + Nicht-String
  const v3 = encryptSeed(SEED, '123456', 'pbkdf2');
  assert.equal(decryptSeed(v3, '123456'), SEED);
  assert.throws(() => decryptSeed(v3.replace(/:[0-9a-f]{24}:/, ':00:'), '123456'), /Ungültiges Wallet-Format/);
  assert.throws(() => decryptSeed(undefined as any, 'x'), /Ungültiges Wallet-Format/);
  assert.throws(() => decryptSeed(enc, undefined as any), /Ungültiges Wallet-Format/);
  // v4: Parameter außerhalb der Grenzen
  assert.throws(() => decryptSeed(set(1, '30'), 'x'), /Ungültiges Wallet-Format/);
  assert.throws(() => decryptSeed(set(1, '2'), 'x'), /Ungültiges Wallet-Format/);
  assert.throws(() => decryptSeed(set(2, '1'), 'x'), /Ungültiges Wallet-Format/);
  assert.throws(() => decryptSeed(set(3, '4'), 'x'), /Ungültiges Wallet-Format/);
});
test('R3-6 Passwort-Randfälle: Unicode-Passwort geht hin und zurück, leeres/anderes Passwort scheitert', () => {
  const pw = 'Pässwörd-日本語-🔐-12345';
  const enc = encryptSeed(SEED, pw);
  assert.equal(decryptSeed(enc, pw), SEED);
  assert.throws(() => decryptSeed(enc, ''), /Falsches Passwort/);
  assert.throws(() => decryptSeed(enc, pw + ' '), /Falsches Passwort/);
  assert.throws(() => decryptSeed(enc, pw.normalize('NFD') === pw ? pw + 'x' : pw.normalize('NFD')), /Falsches Passwort/); // keine stille Normalisierung (siehe Bericht)
});

/* ---------- PIN-Zähler fail-closed ---------- */
function memKv(init: Record<string, string> = {}): KV & { m: Map<string, string>; log: string[] } {
  const m = new Map(Object.entries(init));
  const log: string[] = [];
  return { m, log, get: async (k) => m.get(k) ?? null, set: async (k, v) => { log.push(k + '=' + v); m.set(k, v); }, del: async (k) => { m.delete(k); } };
}
test('R3-7 PIN: Versuch wird VOR der Prüfung gezählt und bei Erfolg zurückgesetzt', async () => {
  const kv = memKv(); const pin = makePin(kv);
  await pin.setup('w1', '482915', 'MeinWalletPasswort1');
  kv.log.length = 0;
  assert.equal(await pin.unlock('w1', '482915'), 'MeinWalletPasswort1');
  const triesWrites = kv.log.filter((l) => l.includes('tries'));
  assert.deepEqual(triesWrites.map((l) => l.split('=')[1]), ['1', '0']); // erst 1 (vor Prüfung), dann 0
  await assert.rejects(pin.unlock('w1', '111112'), /PIN_WRONG:4/);
  await assert.rejects(pin.unlock('w1', '111113'), /PIN_WRONG:3/);
});
test('R3-7 PIN: Abbruch mitten in der Prüfung schenkt keinen freien Versuch', async () => {
  const kv = memKv(); const pin = makePin(kv);
  await pin.setup('w1', '482915', 'MeinWalletPasswort1');
  const orig = kv.set;
  // simuliert: App wird beendet, sobald der Zähler auf 1 steht und die Prüfung läuft (das Zurücksetzen auf 0 kommt nie an)
  kv.set = async (k, v) => { if (k.includes('tries') && v === '0') throw new Error('killed'); return orig(k, v); };
  await assert.rejects(pin.unlock('w1', '482915'));
  assert.equal(await pin.triesLeft('w1'), 4); // der Versuch ist gezählt
});
test('R3-7 PIN: kaputter/negativer/gebrochener Zähler = ausgeschöpft (Blob gelöscht), nicht „0 Versuche“', async () => {
  for (const bad of ['abc', '-3', '1.5', 'NaN', '']) {
    const kv = memKv(); const pin = makePin(kv);
    await pin.setup('w1', '482915', 'MeinWalletPasswort1');
    kv.m.set('kallubi_pin_tries_w1', bad);
    await assert.rejects(pin.unlock('w1', '482915'), /PIN_LOCKED/, 'Zähler ' + bad);
    assert.equal(await pin.has('w1'), false);
  }
  const kv = memKv(); const pin = makePin(kv); // fehlender Zähler (frisch) bleibt gültig
  await pin.setup('w1', '482915', 'x-passwort-123456'); kv.m.delete('kallubi_pin_tries_w1');
  assert.equal(await pin.unlock('w1', '482915'), 'x-passwort-123456');
});

/* ---------- Passwort-Bremse ---------- */
test('R3-8 Passwort-Bremse: 4 freie Versuche, dann 30 s, 60 s, 120 s … max. 1 h; Erfolg setzt zurück', async () => {
  assert.deepEqual([1, 2, 3, 4].map(delayForFailures), [0, 0, 0, 0]);
  assert.equal(delayForFailures(5), BASE_DELAY_MS);
  assert.equal(delayForFailures(6), BASE_DELAY_MS * 2);
  assert.equal(delayForFailures(7), BASE_DELAY_MS * 4);
  assert.equal(delayForFailures(40), MAX_DELAY_MS);
  let now = 1_000_000; const kv = memKv(); const t = makeThrottle(kv, () => now);
  for (let i = 0; i < 4; i++) { assert.equal(await t.waitMs('w'), 0); await t.fail('w'); }
  assert.equal(await t.waitMs('w'), 0 + delayForFailures(4)); // 4 Fehler = noch frei
  await t.fail('w'); // 5.
  assert.equal(await t.waitMs('w'), BASE_DELAY_MS);
  now += 10_000; assert.equal(await t.waitMs('w'), BASE_DELAY_MS - 10_000);
  now += BASE_DELAY_MS; assert.equal(await t.waitMs('w'), 0);
  await t.fail('w'); assert.equal(await t.waitMs('w'), BASE_DELAY_MS * 2);
  await t.ok('w'); assert.equal(await t.waitMs('w'), 0);
});
test('R3-8 Passwort-Bremse: kaputter Zustand und Uhr-Rückstellung bremsen (fail-closed), andere Wallet unberührt', async () => {
  const now = 5_000_000; const kv = memKv({ kallubi_pw_fail_w: '{kaputt' }); const t = makeThrottle(kv, () => now);
  assert.ok((await t.waitMs('w')) > 0);
  assert.equal(await t.waitMs('andere'), 0);
  // Uhr zurückgedreht: „last“ in der Zukunft darf die Wartezeit nicht verlängern oder verkürzen über das Maximum hinaus
  const kv2 = memKv({ kallubi_pw_fail_w: JSON.stringify({ n: 5, last: now + 10 * 3_600_000 }) });
  const w = await makeThrottle(kv2, () => now).waitMs('w');
  assert.ok(w > 0 && w <= BASE_DELAY_MS);
});

/* ---------- Datensatz muss zum Seed passen ---------- */
test('R3-9 Wallet-Datensatz: Adresse/Pfad/Netz müssen zum entschlüsselten Seed passen', () => {
  const secret = { mnemonic: SEED, passphrase: '' };
  assert.doesNotThrow(() => assertRecordMatchesSecret({ address: ME, path: DEFAULT_PATH }, secret));
  assert.throws(() => assertRecordMatchesSecret({ address: EVIL, path: DEFAULT_PATH }, secret), /passt nicht zum Seed/);
  assert.throws(() => assertRecordMatchesSecret({ address: ME, path: "m/44'/0'/0'/0/1" }, secret), /passt nicht zum Seed/);
  assert.throws(() => assertRecordMatchesSecret({ address: ME, path: DEFAULT_PATH, network: 'test' }, secret), /passt nicht zum Seed/);
  assert.throws(() => assertRecordMatchesSecret({ address: ME, path: 'kaputt' }, secret), /ungültig/);
  assert.doesNotThrow(() => assertRecordMatchesSecret({ address: deriveAddress(SEED, DEFAULT_PATH, '', 'test'), path: DEFAULT_PATH, network: 'test' }, secret));
  assert.doesNotThrow(() => assertRecordMatchesSecret({ address: deriveAddress(SEED, DEFAULT_PATH, 'geheim'), path: DEFAULT_PATH }, { mnemonic: SEED, passphrase: 'geheim' }));
  assert.throws(() => assertRecordMatchesSecret({ address: ME, path: DEFAULT_PATH }, { mnemonic: SEED, passphrase: 'geheim' }), /passt nicht/);
});
test('R3-9 Fehlertexte (DE/EN) für Bremse, Datensatz und unklaren Broadcast', () => {
  assert.match(errText('DE', new Error('UNLOCK_WAIT:30')), /30 Sekunden/);
  assert.match(errText('EN', new Error('UNLOCK_WAIT:30')), /30 seconds/);
  assert.match(errText('EN', new Error('Wallet-Datensatz passt nicht zum Seed – nicht entsperrt')), /does not match/);
  assert.match(errText('DE', new Error('Broadcast unklar: ' + TX)), /unklar, ob die Transaktion gesendet/);
  assert.match(errText('EN', new Error('Broadcast unklar: ' + TX)), /unclear whether/);
  assert.match(errText('EN', new Error('Gebaute Transaktion stimmt nicht mit der Bestätigung überein (Ausgang 1) – Senden abgebrochen')), /Nothing was sent/);
});

/* ---------- Update: Rollback/Replay ---------- */
const enc = (s: string) => new TextEncoder().encode(s);
const sk = ed25519.utils.randomSecretKey();
const pk = bytesToHex(ed25519.getPublicKey(sk));
const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');
const mani = (o: Record<string, unknown> = {}) => ({
  package: 'de.kallubi.wallet', versionCode: 10600, versionName: '1.0.6',
  apkUrl: `https://${UPDATE_HOST}/update/android/abc/kallubi-1.0.6-arm64-v8a.apk`,
  sha256: 'a'.repeat(64), size: 57_000_000, issuedAt: '2026-11-12T08:00:00Z', notes: { de: 'Neu', en: 'New' }, ...o,
});
const signed = (obj: unknown) => { const raw = enc(JSON.stringify(obj, null, 2)); return { raw, sig: ed25519.sign(raw, sk) }; };
const run = (m: ReturnType<typeof signed>, extra: Partial<U.CheckDeps> = {}) =>
  U.checkForUpdate({ fetchManifest: async () => m.raw, fetchSignature: async () => b64(m.sig), installedVersionCode: 10501, pubkeyHex: pk, now: () => Date.parse('2026-11-12T09:00:00Z'), ...extra });

test('R3-10 Update: älteres (aber echt signiertes) Manifest als das zuletzt gesehene → Rollback abgelehnt', async () => {
  const old = signed(mani({ versionCode: 10502, issuedAt: '2026-11-01T08:00:00Z' }));
  await assert.rejects(run(old, { lastIssuedMs: Date.parse('2026-11-10T00:00:00Z') }), /UPDATE_ROLLBACK/);
  // gleich alt oder neuer ist ok; ohne gespeicherten Wert ok
  assert.equal((await run(old, { lastIssuedMs: Date.parse('2026-11-01T08:00:00Z') })).status, 'available');
  assert.equal((await run(old, { lastIssuedMs: null })).status, 'available');
});
test('R3-10 Update: Manifest „aus der Zukunft“ (> 24 h) → abgelehnt; Zeitpunkt wird nach Erfolg gemeldet', async () => {
  const fut = signed(mani({ issuedAt: '2026-11-20T00:00:00Z' }));
  await assert.rejects(run(fut), /UPDATE_MANIFEST_FORMAT/);
  let got = 0;
  const ok = signed(mani());
  await run(ok, { onAccepted: (ms) => { got = ms; } });
  assert.equal(got, Date.parse('2026-11-12T08:00:00Z'));
  // abgelehnte Manifeste melden NICHTS (Zähler bleibt)
  let called = false;
  await assert.rejects(run(signed(mani({ issuedAt: '2026-01-01T00:00:00Z' })), { lastIssuedMs: Date.parse('2026-11-01T00:00:00Z'), onAccepted: () => { called = true; } }));
  assert.equal(called, false);
});
test('R3-10 Update: falsche Signatur meldet nie einen Zeitpunkt, Fehlertext Rollback DE/EN', async () => {
  const m = signed(mani()); let called = false;
  const bad = m.sig.slice(); bad[0] ^= 1;
  await assert.rejects(run({ raw: m.raw, sig: bad }, { onAccepted: () => { called = true; } }), /UPDATE_SIG_INVALID/);
  assert.equal(called, false);
  assert.match(U.updateErrorText(true, new U.UpdateError('UPDATE_ROLLBACK')), /Rollback/);
  assert.match(U.updateErrorText(false, new U.UpdateError('UPDATE_ROLLBACK')), /rollback/);
});
test('R3-10 Update: Download-Prüfung (Größe, SHA-256, abgeschnitten) bleibt streng', async () => {
  const data = new Uint8Array(3_000_000).map((_, i) => i % 251);
  const { sha256 } = await import('@noble/hashes/sha2.js');
  const good = bytesToHex(sha256(data));
  const rd = (d: Uint8Array) => async (pos: number, len: number) => d.slice(pos, pos + len);
  await U.verifyDownloadedApk({ sha256: good, size: data.length }, data.length, rd(data));
  await assert.rejects(U.verifyDownloadedApk({ sha256: good, size: data.length }, data.length - 1, rd(data)), /UPDATE_SIZE_MISMATCH/);
  const tam = data.slice(); tam[1_234_567] ^= 1;
  await assert.rejects(U.verifyDownloadedApk({ sha256: good, size: data.length }, data.length, rd(tam)), /UPDATE_HASH_MISMATCH/);
  await assert.rejects(U.verifyDownloadedApk({ sha256: good, size: data.length }, data.length, async (p, l) => data.slice(p, p + l - 1)), /UPDATE_FILE_READ/);
});

/* ---------- SAF: Zurücklesen ---------- */
const safWith = (over: Partial<SafLike>, store: { files: Map<string, string>; deleted: string[] }): SafLike => ({
  requestDirectoryPermissionsAsync: async () => ({ granted: true, directoryUri: 'content://tree/primary%3ADownload' }),
  createFileAsync: async (d, n) => { const u = d + '/document/' + encodeURIComponent(n); store.files.set(u, ''); return u; },
  writeAsStringAsync: async (u, c) => { store.files.set(u, c); },
  readAsStringAsync: async (u) => store.files.get(u) ?? '',
  deleteAsync: async (u) => { store.files.delete(u); store.deleted.push(u); },
  ...over,
});
test('R3-11 SAF: Zurücklesen stimmt → gespeichert; abgeschnitten/leer → Fehler UND kaputte Datei gelöscht', async () => {
  const st = { files: new Map<string, string>(), deleted: [] as string[] };
  const r = await saveBackupToFolder(safWith({}, st), '[{"a":1}]', 'kallubi-wallet-x.json');
  assert.equal(r.status, 'saved');
  assert.equal(st.deleted.length, 0);
  const st2 = { files: new Map<string, string>(), deleted: [] as string[] };
  await assert.rejects(saveBackupToFolder(safWith({ writeAsStringAsync: async (u, c) => { st2.files.set(u, c.slice(0, 3)); } }, st2), '[{"a":1}]', 'k.json'), /SAVE_VERIFY_FAILED/);
  assert.equal(st2.deleted.length, 1);
  assert.equal(st2.files.size, 0);
  // Schreiben wirft → Datei wird ebenfalls aufgeräumt
  const st3 = { files: new Map<string, string>(), deleted: [] as string[] };
  await assert.rejects(saveBackupToFolder(safWith({ writeAsStringAsync: async () => { throw new Error('EACCES'); } }, st3), 'x', 'k.json'));
  assert.equal(st3.deleted.length, 1);
  // PNG-Export (Base64) wird nicht verglichen (Zeilenumbruch-Unterschiede) – bleibt „gespeichert“
  const st4 = { files: new Map<string, string>(), deleted: [] as string[] };
  const png = await saveBackupToFolder(safWith({ readAsStringAsync: async () => 'anders' }, st4), 'QUJD', 'q.png', 'base64', 'image/png');
  assert.equal(png.status, 'saved');
});

/* ---------- Deep-Link-Filter (Build-Plugin) ---------- */
test('R3-12 Plugin: Deep-Link-Filter (VIEW + BROWSABLE/Schema) wird entfernt, MAIN/LAUNCHER bleibt', () => {
  const { stripsDeepLink } = require('../plugins/with-release-config.js');
  const mk = (actions: string[], cats: string[], data: any[] = []) => ({ action: actions.map((a) => ({ $: { 'android:name': a } })), category: cats.map((c) => ({ $: { 'android:name': c } })), data: data.map((d) => ({ $: d })) });
  assert.equal(stripsDeepLink(mk(['android.intent.action.MAIN'], ['android.intent.category.LAUNCHER'])), true);
  assert.equal(stripsDeepLink(mk(['android.intent.action.VIEW'], ['android.intent.category.DEFAULT', 'android.intent.category.BROWSABLE'], [{ 'android:scheme': 'kallubibsvwallet' }])), false);
  assert.equal(stripsDeepLink(mk(['android.intent.action.VIEW'], ['android.intent.category.DEFAULT'], [{ 'android:scheme': 'https', 'android:host': 'x.de' }])), false);
});
