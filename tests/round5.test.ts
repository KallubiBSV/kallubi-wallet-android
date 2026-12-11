/** Sicherheitsrunde 5 (Android): Zwischenablage nach Import, Netzwerk-/Backup-Konfiguration, Explorer-Links, Puffer-Nullung, Autofill. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { HD } from '@bsv/sdk';
import { looksLikeSecret } from '../src/services/secretLike';
import { txExplorerUrl } from '../src/services/network';
import { isKeyString, encryptSeed, decryptSeed } from '../src/services/crypto';
import { normalizeProxyUrl, resolveSwapBase } from '../src/services/swapUrl';
const root = __dirname + '/..';
const read = (f: string) => fs.readFileSync(root + '/' + f, 'utf8');
const ABANDON = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

test('R5: looksLikeSecret erkennt Seed, WIF (auch Testnet), 64-Hex, xprv – nicht Adresse, Betrag, Text', () => {
  assert.equal(looksLikeSecret(ABANDON), true);
  assert.equal(looksLikeSecret('  ' + ABANDON.toUpperCase() + '\n'), true);
  assert.equal(looksLikeSecret('a'.repeat(64)), true);
  assert.equal(looksLikeSecret(HD.fromRandom().toString()), true);
  assert.equal(looksLikeSecret('1BoatSLRHtKNngkdXEeobR76b53LETtpyT'), false);
  assert.equal(looksLikeSecret('0.001'), false);
  assert.equal(looksLikeSecret('Hallo Welt'), false);
  assert.equal(looksLikeSecret(''), false);
  assert.equal(looksLikeSecret('https://kallubi-bsv-explorer.de/?tx=' + 'a'.repeat(64)), false);
});

test('R5: isKeyString kennt auch Testnet-WIF (c…/9…) wie Desktop', () => {
  const { PrivateKey } = require('@bsv/sdk');
  const k = PrivateKey.fromRandom();
  assert.equal(isKeyString(k.toWif()), true);
  assert.equal(isKeyString('cNotAKeyxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'), false);
});

test('R5: Verschlüsselung bleibt kompatibel nach Puffer-Nullung (v4 + v3, falsches Passwort)', () => {
  const e4 = encryptSeed(ABANDON, 'ein-sehr-langes-passwort');
  assert.ok(e4.startsWith('v4:'));
  assert.equal(decryptSeed(e4, 'ein-sehr-langes-passwort'), ABANDON);
  assert.equal(decryptSeed(e4, 'ein-sehr-langes-passwort'), ABANDON); // zweimal: nichts Geteiltes wurde genullt
  assert.throws(() => decryptSeed(e4, 'falsches-passwort-x'), /Falsches Passwort/);
  const e3 = encryptSeed('123456', 'abcdef', 'pbkdf2');
  assert.ok(e3.startsWith('v3:'));
  assert.equal(decryptSeed(e3, 'abcdef'), '123456');
});

test('R5: Explorer-Link nimmt nur eine echte txid (64 Hex) auf', () => {
  const tx = 'ab'.repeat(32);
  assert.equal(txExplorerUrl(tx, 'main'), 'https://kallubi-bsv-explorer.de/?tx=' + tx);
  assert.equal(txExplorerUrl(tx.toUpperCase(), 'main'), 'https://kallubi-bsv-explorer.de/?tx=' + tx);
  assert.equal(txExplorerUrl(tx, 'test'), 'https://test.whatsonchain.com/tx/' + tx);
  for (const bad of ['', 'abc', tx + '&x=1', '../../evil', tx + '/../x', null as any, undefined as any]) {
    assert.equal(txExplorerUrl(bad, 'main'), 'https://kallubi-bsv-explorer.de/');
    assert.equal(txExplorerUrl(bad, 'test'), 'https://test.whatsonchain.com/');
  }
});

test('R5/R5b: Swap-Adresse ist fest die eingebaute Basis (kein Override, auch nicht gleicher Host)', () => {
  const base = 'https://kallubi-swap-proxy.example.workers.dev/v1';
  assert.equal(resolveSwapBase('https://kallubi-swap-proxy.example.workers.dev/v2', base), base);
  for (const evil of ['https://evil.example/v1', 'https://kallubi-swap-proxy.example.workers.dev.evil.example/v1', 'http://kallubi-swap-proxy.example.workers.dev/v1', 'https://u:p@kallubi-swap-proxy.example.workers.dev/v1', 'nope', '', null]) {
    assert.equal(resolveSwapBase(evil as any, base), base, String(evil));
  }
  assert.equal(resolveSwapBase('https://a.dev/v1', ''), '');
  assert.equal(normalizeProxyUrl('https://a.dev/v1'), 'https://a.dev/v1');
});

test('R5: Plugin schreibt Netzwerk-Sicherheitskonfiguration (nur System-CAs, kein Klartext) und leere Backup-Regeln', () => {
  const p = require('../plugins/with-release-config.js');
  assert.match(p.NETWORK_SECURITY_XML, /cleartextTrafficPermitted="false"/);
  assert.match(p.NETWORK_SECURITY_XML, /<certificates src="system"/);
  assert.doesNotMatch(p.NETWORK_SECURITY_XML, /src="user"/);
  for (const x of [p.BACKUP_NONE_XML, p.EXTRACTION_NONE_XML]) {
    for (const d of ['root', 'file', 'database', 'sharedpref', 'external']) assert.ok(x.includes(`<exclude domain="${d}"`), d);
    assert.doesNotMatch(x, /<include/);
  }
  assert.match(p.EXTRACTION_NONE_XML, /<cloud-backup>[\s\S]*<device-transfer>/);
  const src = read('plugins/with-release-config.js');
  assert.match(src, /networkSecurityConfig/);
  assert.match(src, /usesCleartextTraffic.*false/);
});

test('R5: Eingabefelder – Autofill/Rechtschreibung aus (Passwort-Manager/Tastatur lernen kein Passwort, Seed, Schlüssel)', () => {
  const ui = read('src/components/ui.tsx');
  assert.match(ui, /importantForAutofill="no"/);
  // jedes rohe TextInput in der App trägt die Schalter (oder bekommt sie über Field)
  for (const f of ['src/app/index.tsx', 'src/app/restore.tsx', 'src/app/(tabs)/more.tsx', 'src/app/(tabs)/send.tsx']) {
    const src = read(f);
    const tags = src.match(/<TextInput[\s\S]*?(?:\/>|>\s*\n)/g) ?? [];
    for (const t of tags) assert.match(t, /importantForAutofill="no"/, f + ': ' + t.slice(0, 80));
  }
});

test('R5: Zwischenablage nach Import wird geleert (Aufrufe im Wallet-Kontext)', () => {
  const ctx = read('src/context/WalletContext.tsx');
  assert.equal((ctx.match(/clearClipboardIfSecret\(looksLikeSecret\)/g) ?? []).length >= 3, true, 'Seed-Import, Wiederherstellung, Schlüssel-Import');
});
