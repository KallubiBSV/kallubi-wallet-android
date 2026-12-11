import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decryptSeed, encryptSeed, encryptV2ForTest, isLegacyV2 } from '../src/services/crypto';
import { parseImportFile, validateImportEntry } from '../src/services/importFile';
import { deriveAddress } from '../src/services/wallet';

const ABANDON = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const SALT = new Uint8Array(16).fill(7);
const plain = JSON.stringify({ mnemonic: ABANDON, passphrase: '' });

test('Fix 6: v2 mit richtigem Passwort', () => {
  const v2 = encryptV2ForTest(plain, 'test-pw-1', SALT);
  assert.ok(isLegacyV2(v2));
  assert.equal(decryptSeed(v2, 'test-pw-1'), plain);
});

test('Fix 6: v2 mit falschem Passwort wird erkannt', () => {
  const v2 = encryptV2ForTest(plain, 'test-pw-1', SALT);
  assert.throws(() => decryptSeed(v2, 'falsch'), /Falsches Passwort/);
});

test('Fix 6: v3 mit falschem Passwort wird erkannt', () => {
  const v3 = encryptSeed(plain, 'test-pw-1');
  assert.ok(!isLegacyV2(v3));
  assert.throws(() => decryptSeed(v3, 'falsch'), /Falsches Passwort/);
});

const PATH = "m/44'/0'/0'/0/0";
function entry(over: Record<string, unknown> = {}) {
  return { id: 'fremde-id', name: 'Test', address: deriveAddress(ABANDON, PATH), path: PATH, encryptedMnemonic: encryptSeed(plain, 'pw'), createdAt: 1, ...over };
}

test('Fix 5: gültiger Import bekommt neue ID', () => {
  const w = validateImportEntry(entry(), 'pw');
  assert.notEqual(w.id, 'fremde-id');
  assert.equal(w.address, deriveAddress(ABANDON, PATH));
});

test('Fix 5: Adresse passt nicht zum Seed → abgelehnt', () => {
  assert.throws(() => validateImportEntry(entry({ address: deriveAddress(ABANDON, "m/44'/0'/0'/0/1") }), 'pw'), /passt NICHT/);
});

test('Fix 5: falsche Typen / Pfade → abgelehnt', () => {
  assert.throws(() => validateImportEntry(entry({ path: 'evil' }), 'pw'), /path/);
  assert.throws(() => validateImportEntry(entry({ address: 42 }), 'pw'), /address/);
  assert.throws(() => validateImportEntry(entry({ name: {} }), 'pw'), /name/);
  assert.throws(() => validateImportEntry(entry(), 'falsch'), /Passwort/);
  assert.throws(() => validateImportEntry('x', 'pw'));
});

test('Fix 5/6: v2-Import wird als v3 neu verschlüsselt, Duplikate übersprungen', () => {
  const e = entry({ encryptedMnemonic: encryptV2ForTest(plain, 'pw', SALT) });
  const r = parseImportFile(JSON.stringify([e, e]), 'pw', []);
  assert.equal(r.wallets.length, 1);
  assert.equal(r.skipped, 1);
  assert.ok(!isLegacyV2(r.wallets[0].encryptedMnemonic));
  const r2 = parseImportFile(JSON.stringify(e), 'pw', [{ address: e.address as string, path: PATH }]);
  assert.equal(r2.wallets.length, 0);
});
