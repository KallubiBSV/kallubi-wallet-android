/**
 * r13 (Android, Gleichstand mit Desktop): 1) WIF-Netz-Versionsbyte beim Import (0x80 main / 0xef test), gleiche Fehler/Texte wie Desktop,
 * eigene Sicherungsdateien ausgenommen. 2) Wallet-Datensatz-Prüfung: jeder Pfad muss ableitbar sein und genau diese Adresse ergeben
 * (Gegenstück zur Desktop-Prüfung der HD-Zeilen mit Guthaben; Android speichert keine HD-Zeilen, der Datensatz selbst wird immer gegen Seed+Pfad geprüft).
 * Anlass: Folgebefunde zur Sicherheitsprüfung von sirdeggen.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import nodeCrypto from 'node:crypto';
import { PrivateKey, Utils } from '@bsv/sdk';
import { assertWifNetwork, deriveAddress } from '../src/services/wallet';
import { setActiveNetwork, getNetwork } from '../src/services/network';
import { assertRecordMatchesSecret } from '../src/services/walletRecord';
import { parseImportFile } from '../src/services/importFile';
import { decryptSeed } from '../src/services/crypto';
import { errText } from '../src/i18n/errors';

const M = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const key = PrivateKey.fromHex('00'.repeat(31) + '2a');
const wifMain = key.toWif(); // 0x80
// Kompressionsbyte 0x01 anhängen, damit es eine gültige komprimierte WIF ist
const wifTestC = Utils.toBase58Check([...key.toArray(), 0x01], [0xef]);
const wifMainC = Utils.toBase58Check([...key.toArray(), 0x01], [0x80]);

test('Mainnet gewählt: Mainnet-WIF ok, Testnet-WIF abgelehnt (WIF_NETWORK: test)', () => {
  assert.doesNotThrow(() => assertWifNetwork(wifMain, 'main'));
  assert.doesNotThrow(() => assertWifNetwork(wifMainC, 'main'));
  assert.throws(() => assertWifNetwork(wifTestC, 'main'), { message: 'WIF_NETWORK: test' });
});

test('Testnet gewählt: Testnet-WIF ok, Mainnet-WIF abgelehnt (WIF_NETWORK: main)', () => {
  assert.doesNotThrow(() => assertWifNetwork(wifTestC, 'test'));
  assert.throws(() => assertWifNetwork(wifMain, 'test'), { message: 'WIF_NETWORK: main' });
  assert.throws(() => assertWifNetwork(wifMainC, 'test'), { message: 'WIF_NETWORK: main' });
});

test('64-stelliges Hex hat kein Netz-Byte und bleibt in beiden Netzen erlaubt', () => {
  const hex = key.toHex();
  assert.doesNotThrow(() => assertWifNetwork(hex, 'main'));
  assert.doesNotThrow(() => assertWifNetwork(hex, 'test'));
});

test('Unbekanntes Versionsbyte → WIF_NETWORK: unknown; Müll → ebenfalls abgelehnt', () => {
  const odd = Utils.toBase58Check([...key.toArray(), 0x01], [0x05]);
  assert.throws(() => assertWifNetwork(odd, 'main'), { message: 'WIF_NETWORK: unknown' });
  assert.throws(() => assertWifNetwork(odd, 'test'), { message: 'WIF_NETWORK: unknown' });
  assert.throws(() => assertWifNetwork('nicht-base58-0OIl', 'main'), /WIF_NETWORK: unknown/);
});

test('Fehlertexte identisch zum Desktop (DE/EN, $1 = main|test|unknown)', () => {
  const de = 'Dieser Schlüssel gehört zum anderen Netz (test) – oben das Netz umschalten oder den passenden Schlüssel verwenden';
  const en = 'This key belongs to the other network (test) – switch the network at the top or use the matching key';
  assert.equal(errText('DE', new Error('WIF_NETWORK: test')), de);
  assert.equal(errText('EN', new Error('WIF_NETWORK: test')), en);
  assert.match(errText('EN', new Error('WIF_NETWORK: unknown')), /\(unknown\)/);
  // Desktop-Quelle (falls im Monorepo-Layout vorhanden) enthält exakt dieselben Texte
  const desk = path.resolve(__dirname, '../../../kallubi-desktop-r6/i18n-errors.js');
  if (fs.existsSync(desk)) {
    const s = fs.readFileSync(desk, 'utf8');
    assert.ok(s.includes(de.replace('(test)', '($1)')) && s.includes(en.replace('(test)', '($1)')), 'Desktop-Text weicht ab');
  }
});

test('importKey ruft die Prüfung nach der WIF-Syntaxprüfung mit dem aktiven Netz auf; Sicherungsdateien nicht', () => {
  const ctx = fs.readFileSync(path.resolve(__dirname, '../src/context/WalletContext.tsx'), 'utf8');
  const body = ctx.slice(ctx.indexOf('const importKey = useCallback('), ctx.indexOf('const verifyPassword'));
  const iFromWif = body.indexOf('PrivateKey.fromWif(raw)');
  const iNet = body.indexOf('assertWifNetwork(raw, getNetwork())');
  assert.ok(iFromWif > 0 && iNet > iFromWif, 'Netzprüfung fehlt oder steht vor der Syntaxprüfung');
  assert.ok(body.indexOf("persist(name, password, raw, '', 'wif')") > iNet, 'Speichern muss nach der Netzprüfung kommen');
  // einziger Weg, einen getippten Schlüssel zu speichern: persist(..., 'wif') kommt nur in importKey vor
  assert.equal((ctx.match(/persist\([^)]*'wif'\)/g) ?? []).length, 1);
  const imp = fs.readFileSync(path.resolve(__dirname, '../src/services/importFile.ts'), 'utf8');
  assert.ok(!/assertWifNetwork/.test(imp), 'eigene Sicherungsdateien sind ausgenommen (immer 0x80)');
});

test('Eigene Desktop-Sicherung mit WIF (immer 0x80) bleibt importierbar – auch bei gewähltem Testnet', () => {
  const prev = getNetwork();
  try {
    for (const net of ['main', 'test'] as const) {
      setActiveNetwork(net);
      const addr = deriveAddress(wifMain, 'wif', '');
      const inner = { mnemonic: '', wif: wifMain, address: addr, derivationMode: 'wif', derivationPath: 'wif' };
      const salt = nodeCrypto.randomBytes(16), iv = nodeCrypto.randomBytes(12);
      const k = nodeCrypto.scryptSync('desktop-passwort-12', salt, 32, { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
      const c = nodeCrypto.createCipheriv('aes-256-gcm', k, iv);
      const enc = Buffer.concat([c.update(Buffer.from(JSON.stringify(inner), 'utf8')), c.final()]);
      const file = { v: 2, salt: salt.toString('hex'), iv: iv.toString('hex'), tag: c.getAuthTag().toString('hex'), data: enc.toString('hex') };
      const r = parseImportFile(JSON.stringify(file), 'desktop-passwort-12', []);
      assert.equal(r.wallets.length, 1, net);
      assert.equal(decryptSeed(r.wallets[0].encryptedMnemonic, 'desktop-passwort-12'), wifMain);
    }
  } finally { setActiveNetwork(prev); }
});

/* ---------- Datensatz-Prüfung (Gegenstück zur Desktop-HD-Zeilen-Prüfung) ---------- */
test('Datensatz: nicht ableitbarer Pfadtext wird nie akzeptiert (kein ungeprüfter Pfad wie früher bei Desktop-HD-Zeilen)', () => {
  const secret = { mnemonic: M, passphrase: '' };
  const addr = deriveAddress(M, "m/44'/0'/0'/0/0", '');
  for (const p of ['weird', '', "m/0'/x", 'm/../../1', "m/44'/0'/0'/0/0 ", 'kallubi-x']) {
    assert.throws(() => assertRecordMatchesSecret({ address: addr, path: p }, secret), /Wallet-Datensatz (ungültig|passt nicht zum Seed)/, 'Pfad "' + p + '"');
  }
  // gültige Pfade nur mit der exakt dazu abgeleiteten Adresse
  assert.doesNotThrow(() => assertRecordMatchesSecret({ address: deriveAddress(M, 'kallubi', ''), path: 'kallubi' }, secret));
  assert.throws(() => assertRecordMatchesSecret({ address: addr, path: 'kallubi' }, secret), /passt nicht zum Seed/);
  assert.throws(() => assertRecordMatchesSecret({ address: deriveAddress(PrivateKey.fromHex('00'.repeat(31) + '09').toWif(), 'wif', ''), path: "m/44'/0'/0'/0/0" }, secret), /passt nicht zum Seed/);
});

test('Datensatz: Schlüssel-Wallet (path wif) – fremde Adresse abgelehnt, eigene akzeptiert', () => {
  const own = deriveAddress(wifMain, 'wif', '');
  const other = deriveAddress(PrivateKey.fromHex('00'.repeat(31) + '2b').toWif(), 'wif', '');
  assert.doesNotThrow(() => assertRecordMatchesSecret({ address: own, path: 'wif' }, { mnemonic: wifMain, passphrase: '' }));
  assert.throws(() => assertRecordMatchesSecret({ address: other, path: 'wif' }, { mnemonic: wifMain, passphrase: '' }), /passt nicht zum Seed/);
});
