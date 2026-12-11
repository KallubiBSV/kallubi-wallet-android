/** r4: Sicherungsdatei-KDF (scrypt v4), Rückwärtskompatibilität (v3/v2), Desktop-Dateien, Passwort-Stärke. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import nodeCrypto from 'node:crypto';
import { decryptSeed, encryptSeed, encryptV2ForTest, needsKdfUpgrade } from '../src/services/crypto';
import { PrivateKey } from '@bsv/sdk';
import { deriveAddress } from '../src/services/wallet';
import { parseImportFile, isDesktopBackup } from '../src/services/importFile';
import { MIN_WALLET_PASSWORD, passwordStrength } from '../src/services/passwordStrength';

const M = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const PATH = "m/44'/0'/0'/0/0";
const PACK = JSON.stringify({ mnemonic: M, passphrase: '' });

test('Neu: v4 (scrypt N=2^15, r=8, p=1), Rundlauf, falsches Passwort, Manipulation', () => {
  const enc = encryptSeed(PACK, 'ein-langes-passwort-1');
  const p = enc.split(':');
  assert.deepEqual(p.slice(0, 4), ['v4', '15', '8', '1']);
  assert.equal(p.length, 7);
  assert.equal(decryptSeed(enc, 'ein-langes-passwort-1'), PACK);
  assert.throws(() => decryptSeed(enc, 'falsch'), /Falsches Passwort/);
  const bad = enc.slice(0, -2) + (enc.endsWith('00') ? '01' : '00'); // letztes Byte (Tag) ändern
  assert.throws(() => decryptSeed(bad, 'ein-langes-passwort-1'), /Falsches Passwort/);
  assert.ok(!needsKdfUpgrade(enc));
  assert.notEqual(enc, encryptSeed(PACK, 'ein-langes-passwort-1'), 'Salz/IV zufällig');
});

test('v4: Parameter streng begrenzt (Speicherbomben in fremden Dateien)', () => {
  const [, , , , salt, iv, ct] = encryptSeed(PACK, 'pw-pw-pw-pw-pw').split(':');
  for (const bad of [['30', '8', '1'], ['13', '8', '1'], ['18', '8', '1'], ['15', '16', '1'], ['15', '8', '4'], ['x', '8', '1']])
    assert.throws(() => decryptSeed(['v4', ...bad, salt, iv, ct].join(':'), 'pw-pw-pw-pw-pw'), /Ungültiges Wallet-Format/, bad.join(','));
  assert.throws(() => decryptSeed('v4:15:8:1:aa', 'x'), /Ungültiges Wallet-Format/);
});

test('ALTE Android-Sicherung (v3, PBKDF2 50.000, eingefroren) lässt sich weiter öffnen und wird als v4 importiert', () => {
  const v = JSON.parse(fs.readFileSync(__dirname + '/vectors/android-v3-pbkdf2-50k.json', 'utf8'));
  assert.ok(v.enc.startsWith('v3:'));
  assert.equal(decryptSeed(v.enc, v.pw), PACK);
  assert.ok(needsKdfUpgrade(v.enc));
  const file = JSON.stringify([{ id: 'x', name: 'Alt', address: v.address, path: v.path, encryptedMnemonic: v.enc, createdAt: 1 }]);
  const r = parseImportFile(file, v.pw, []);
  assert.equal(r.wallets.length, 1);
  assert.ok(r.wallets[0].encryptedMnemonic.startsWith('v4:'), 'beim Import auf scrypt umgeschlüsselt');
  assert.equal(decryptSeed(r.wallets[0].encryptedMnemonic, v.pw), PACK);
});

test('Alte v2-Datei weiter lesbar', () => {
  const v2 = encryptV2ForTest(PACK, 'alt-pw-12345', new Uint8Array(16).fill(7));
  assert.equal(decryptSeed(v2, 'alt-pw-12345'), PACK);
  assert.ok(needsKdfUpgrade(v2));
});

/** Desktop-Format exakt wie wallet-store.cjs (scryptSync N=32768 (v2) bzw. 16384 (v1), r=8, p=1, AES-256-GCM, Tag getrennt). */
function desktopFile(inner: object, password: string, v: 1 | 2) {
  const salt = nodeCrypto.randomBytes(16), iv = nodeCrypto.randomBytes(12);
  const key = nodeCrypto.scryptSync(password, salt, 32, v >= 2 ? { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 } : { N: 16384, r: 8, p: 1 });
  const c = nodeCrypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(Buffer.from(JSON.stringify(inner), 'utf8')), c.final()]);
  return { v, salt: salt.toString('hex'), iv: iv.toString('hex'), tag: c.getAuthTag().toString('hex'), data: enc.toString('hex') };
}

test('Desktop-Sicherungsdatei (kallubi/bip44/wif, v1+v2) wird gelesen, Adresse geprüft, als v4 gespeichert', () => {
  const kallubiAddr = deriveAddress(M, 'kallubi', '');
  const bipAddr = deriveAddress(M, PATH, '');
  const cases: [object, 1 | 2, string, string][] = [
    [{ mnemonic: M, passphrase: '', address: kallubiAddr, derivationMode: 'kallubi', derivationPath: 'kallubi' }, 2, 'kallubi', M],
    [{ mnemonic: M, passphrase: '', address: bipAddr, derivationMode: 'bip44', derivationPath: PATH }, 2, PATH, M],
    [{ mnemonic: M, passphrase: '', address: bipAddr, derivationMode: 'bip44', derivationPath: PATH }, 1, PATH, M],
  ];
  for (const [inner, v, path, mn] of cases) {
    const f = desktopFile(inner, 'desktop-passwort-12', v);
    assert.ok(isDesktopBackup(f));
    const r = parseImportFile(JSON.stringify(f), 'desktop-passwort-12', []);
    assert.equal(r.wallets.length, 1);
    assert.equal(r.wallets[0].path, path);
    assert.equal(r.wallets[0].address, (inner as any).address);
    assert.ok(r.wallets[0].encryptedMnemonic.startsWith('v4:'));
    assert.equal(JSON.parse(decryptSeed(r.wallets[0].encryptedMnemonic, 'desktop-passwort-12')).mnemonic, mn);
  }
  // WIF-Wallet
  const wif = PrivateKey.fromHex('00'.repeat(31) + '07').toWif(); // Test-Schlüssel (wertlos)
  const wAddr = deriveAddress(wif, 'wif', '');
  const fw = desktopFile({ mnemonic: '', wif, address: wAddr, derivationMode: 'wif', derivationPath: 'wif' }, 'desktop-passwort-12', 2);
  const rw = parseImportFile(JSON.stringify(fw), 'desktop-passwort-12', []);
  assert.equal(rw.wallets[0].path, 'wif');
  assert.equal(decryptSeed(rw.wallets[0].encryptedMnemonic, 'desktop-passwort-12'), wif);
});

test('Desktop-Datei: falsches Passwort, falsche Adresse (Manipulation), kaputte Felder → abgelehnt', () => {
  const addr = deriveAddress(M, PATH, '');
  const good = desktopFile({ mnemonic: M, passphrase: '', address: addr, derivationMode: 'bip44', derivationPath: PATH }, 'desktop-passwort-12', 2);
  assert.throws(() => parseImportFile(JSON.stringify(good), 'falsch-falsch-1', []), /Falsches Passwort/);
  const evil = desktopFile({ mnemonic: M, passphrase: '', address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT', derivationMode: 'bip44', derivationPath: PATH }, 'desktop-passwort-12', 2);
  assert.throws(() => parseImportFile(JSON.stringify(evil), 'desktop-passwort-12', []), /passt NICHT/);
  assert.throws(() => parseImportFile(JSON.stringify({ ...good, salt: 'zz' }), 'desktop-passwort-12', []));
  assert.throws(() => parseImportFile(JSON.stringify({ ...good, data: good.data.slice(0, -2) }), 'desktop-passwort-12', []), /Falsches Passwort/);
  const dup = parseImportFile(JSON.stringify(good), 'desktop-passwort-12', [{ address: addr, path: PATH }]);
  assert.equal(dup.skipped, 1);
});

test('Mindest-Passwort 12 für neue Passwörter + Stärke-Hinweis', () => {
  assert.match(fs.readFileSync(__dirname + '/../src/context/WalletContext.tsx', 'utf8'), /export const MIN_PASSWORD = 12;/);
  assert.equal(MIN_WALLET_PASSWORD, 12);
  assert.equal(passwordStrength('kurz12345').level, 0);
  assert.equal(passwordStrength('elfzeichen1').tooShort, true);
  assert.equal(passwordStrength('passwort12345').level, 1);
  assert.equal(passwordStrength('aaaaaaaaaaaaaaaa').level, 1);
  assert.equal(passwordStrength('Zwoelfzeichen').level, 2);
  assert.equal(passwordStrength('Pferd Batterie Klammer Zug').level, 3);
  assert.equal(passwordStrength('x7#Kq9!mZp2$vL').level, 3);
});

test('PIN-Blobs werden neu mit scrypt (v4) geschrieben; PBKDF2 bleibt nur zum Lesen alter Datensätze', () => {
  const core = fs.readFileSync(__dirname + '/../src/services/pinCore.ts', 'utf8');
  assert.match(core, /encryptSeedAsync\(password, pin\)/); // UI-Fix 2.12.: Async-Fassung (gleiches v4-Format)
  assert.doesNotMatch(core, /encryptSeed\(password, pin, 'pbkdf2'\)/);
  assert.ok(encryptSeed('x', 'abc', 'pbkdf2').startsWith('v3:'));
  assert.ok(encryptSeed('x', 'abc').startsWith('v4:'));
});
