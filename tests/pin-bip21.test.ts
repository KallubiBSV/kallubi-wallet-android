import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_TRIES, KV, isValidPin, isWeakPin, makePin } from '../src/services/pinCore';
import { amountParamToSats, buildPaymentUri, parsePaymentUri, satsToAmountParam } from '../src/services/bip21';

function mem(): KV & { m: Map<string, string> } {
  const m = new Map<string, string>();
  return { m, get: async (k) => m.get(k) ?? null, set: async (k, v) => void m.set(k, v), del: async (k) => void m.delete(k) };
}

test('PIN: Format und schwache PINs', () => {
  assert.ok(isValidPin('135790'));
  for (const bad of ['12345', '1234567', 'abcdef', '12 345', '']) assert.equal(isValidPin(bad), false);
  for (const weak of ['000000', '111111', '123456', '654321', '121212', '123123', '234567']) assert.equal(isWeakPin(weak), true, weak);
  for (const ok of ['135790', '472913', '908172']) assert.equal(isWeakPin(ok), false, ok);
});

test('PIN: Einrichten, richtige PIN gibt das Passwort, Datensatz enthält kein Klartext-Passwort', async () => {
  const kv = mem();
  const p = makePin(kv);
  await assert.rejects(() => p.setup('w1', '123456', 'geheim-PW-1'), /PIN_WEAK/);
  await assert.rejects(() => p.setup('w1', '12', 'x'), /PIN_FORMAT/);
  await p.setup('w1', '472913', 'geheim-PW-1');
  assert.equal(await p.has('w1'), true);
  assert.equal(await p.has('w2'), false);
  for (const v of kv.m.values()) assert.ok(!v.includes('geheim-PW-1'));
  assert.equal(await p.unlock('w1', '472913'), 'geheim-PW-1');
});

test('PIN: falsche PIN zählt runter, nach 5 Fehlern wird alles gelöscht (nur noch Passwort)', async () => {
  const kv = mem();
  const p = makePin(kv);
  await p.setup('w1', '472913', 'pw-12345');
  for (let i = 1; i < MAX_TRIES; i++) await assert.rejects(() => p.unlock('w1', '000001'), new RegExp('PIN_WRONG:' + (MAX_TRIES - i)));
  assert.equal(await p.triesLeft('w1'), 1);
  await assert.rejects(() => p.unlock('w1', '000001'), /PIN_LOCKED/);
  assert.equal(await p.has('w1'), false);
  await assert.rejects(() => p.unlock('w1', '472913'), /PIN_OFF/); // auch die richtige PIN geht danach nicht mehr
});

test('PIN: richtige Eingabe setzt den Fehlerzähler zurück', async () => {
  const p = makePin(mem());
  await p.setup('w1', '472913', 'pw-12345');
  await assert.rejects(() => p.unlock('w1', '111112'), /PIN_WRONG:4/);
  await p.unlock('w1', '472913');
  assert.equal(await p.triesLeft('w1'), MAX_TRIES);
  await p.remove('w1');
  assert.equal(await p.has('w1'), false);
});

const A = '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA';
test('BIP21: Betrag sats ↔ BSV-Text', () => {
  assert.equal(satsToAmountParam(100_000_000), '1');
  assert.equal(satsToAmountParam(123_456_789), '1.23456789');
  assert.equal(satsToAmountParam(50_000), '0.0005');
  assert.equal(satsToAmountParam(1), '0.00000001');
  assert.equal(amountParamToSats('0.0005'), 50_000);
  assert.equal(amountParamToSats('21'), 2_100_000_000);
  for (const bad of ['', '-1', '1e5', '0.123456789', 'abc', '0', '1,5']) assert.throws(() => amountParamToSats(bad), bad);
  assert.throws(() => satsToAmountParam(0));
  assert.throws(() => satsToAmountParam(1.5));
});

test('BIP21: URI bauen und wieder lesen (Betrag, Label, Umlaute, Sonderzeichen)', () => {
  const u = buildPaymentUri({ address: A, amountSats: 150_000, label: 'Café Müller & Söhne', message: 'Rechnung #42' });
  assert.equal(u.startsWith('bitcoin:' + A + '?amount=0.0015&label='), true);
  assert.ok(!u.includes(' ') && !u.includes('&label=Caf '));
  const p = parsePaymentUri(u);
  assert.deepEqual(p, { address: A, amountSats: 150_000, label: 'Café Müller & Söhne', message: 'Rechnung #42' });
  assert.equal(buildPaymentUri({ address: A }), 'bitcoin:' + A);
  assert.deepEqual(parsePaymentUri(A), { address: A });
});

test('BIP21: andere Schemata, Fehler, req-Parameter, Injektion', () => {
  assert.equal(parsePaymentUri('bitcoin-sv:' + A + '?amount=1').amountSats, 100_000_000);
  assert.equal(parsePaymentUri('BITCOIN:' + A).address, A);
  assert.throws(() => parsePaymentUri('ethereum:0xabc'));
  assert.throws(() => parsePaymentUri('bitcoin:' + A + '?amount=abc'));
  assert.throws(() => parsePaymentUri('bitcoin:' + A + '?req-foo=1'), /Pflicht/);
  assert.throws(() => parsePaymentUri('bitcoin:notanaddress'));
  assert.throws(() => parsePaymentUri(''));
  // Label kann keine zweite Adresse/Betrag einschleusen
  const p = parsePaymentUri('bitcoin:' + A + '?label=x%26amount%3D999&amount=0.1');
  assert.equal(p.amountSats, 10_000_000);
  assert.equal(p.label, 'x&amount=999');
  assert.ok(parsePaymentUri('bitcoin:' + A + '?label=' + 'a'.repeat(500)).label!.length <= 80);
});

test('PIN: neue Datensätze sind v4 (scrypt); alter PBKDF2-Datensatz wird nach Erfolg umgeschrieben, Wallet bleibt unberührt', async () => {
  const { encryptSeed, decryptSeed, needsKdfUpgrade } = require('../src/services/crypto');
  const kv = mem();
  const p = makePin(kv);
  await p.setup('w1', '472913', 'geheim-PW-1');
  const blob = [...kv.m.values()].find((v) => v.startsWith('v4:') || v.startsWith('v3:'));
  assert.ok(blob && blob.startsWith('v4:'), 'neues Setup muss scrypt/v4 schreiben');
  assert.equal(needsKdfUpgrade(blob), false);

  // alten v3-Datensatz einspielen (wie vor dieser Runde)
  const old = encryptSeed('geheim-PW-1', '472913', 'pbkdf2');
  assert.ok(old.startsWith('v3:'));
  await kv.set('kallubi_pin_blob_w1', old);
  await kv.set('kallubi_pin_tries_w1', '0');
  const pw = await p.unlock('w1', '472913');
  assert.equal(pw, 'geheim-PW-1');
  const migrated = await kv.get('kallubi_pin_blob_w1');
  assert.ok(migrated && migrated.startsWith('v4:'), 'nach Erfolg muss v4 liegen');
  assert.equal(decryptSeed(migrated, '472913'), 'geheim-PW-1');
  assert.equal(await p.unlock('w1', '472913'), 'geheim-PW-1'); // zweiter Versuch, bereits v4
});

test('PIN: falsche PIN an einem alten v3-Datensatz zählt runter und schreibt nicht um', async () => {
  const { encryptSeed } = require('../src/services/crypto');
  const kv = mem();
  const p = makePin(kv);
  await kv.set('kallubi_pin_blob_w1', encryptSeed('pw-12345', '472913', 'pbkdf2'));
  await kv.set('kallubi_pin_tries_w1', '0');
  await assert.rejects(() => p.unlock('w1', '000001'), /PIN_WRONG:4/);
  const blob = await kv.get('kallubi_pin_blob_w1');
  assert.ok(blob && blob.startsWith('v3:'), 'bei Fehlversuch bleibt v3 stehen');
  assert.equal(await p.unlock('w1', '472913'), 'pw-12345');
  const after = await kv.get('kallubi_pin_blob_w1');
  assert.ok(after && after.startsWith('v4:'));
});

test('PIN: scheitert das Umschreiben, bleibt der alte Datensatz und das Passwort ist weiter nutzbar', async () => {
  const { encryptSeed } = require('../src/services/crypto');
  const kv = mem();
  const p = makePin(kv);
  const old = encryptSeed('pw-bleibt', '472913', 'pbkdf2');
  await kv.set('kallubi_pin_blob_w1', old);
  await kv.set('kallubi_pin_tries_w1', '0');
  const realSet = kv.set;
  let once = 0;
  kv.set = async (k, v) => {
    // ersten erfolgreichen Tries-Reset erlauben; Schreiben des neuen Blobs verweigern
    if (k.startsWith('kallubi_pin_blob_') && once++ >= 0 && v.startsWith('v4:')) throw new Error('disk-full');
    return realSet(k, v);
  };
  assert.equal(await p.unlock('w1', '472913'), 'pw-bleibt');
  kv.set = realSet;
  assert.equal(await kv.get('kallubi_pin_blob_w1'), old, 'alter Blob muss stehen bleiben');
  assert.equal(await p.unlock('w1', '472913'), 'pw-bleibt');
});
