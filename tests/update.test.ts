/** r4: Update-Prüfung – Signatur, Manifest, Version, Adresse, Größe/SHA-256, 24-h-Takt. Nur Wegwerf-Testschlüssel (nie der echte). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ed25519 } from '@noble/curves/ed25519.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import * as U from '../src/services/update';
import { UPDATE_HOST, UPDATE_PUBKEY_HEX } from '../src/config/update';

const enc = (s: string) => new TextEncoder().encode(s);
const sk = ed25519.utils.randomSecretKey();
const pk = bytesToHex(ed25519.getPublicKey(sk));
const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');

const manifest = (o: Record<string, unknown> = {}) => ({
  package: 'de.kallubi.wallet', versionCode: 10600, versionName: '1.0.6',
  apkUrl: `https://${UPDATE_HOST}/update/android/abc/kallubi-1.0.6-arm64-v8a.apk`,
  sha256: 'a'.repeat(64), size: 57_000_000, issuedAt: '2026-11-12T08:00:00Z', notes: { de: 'Neu', en: 'New' }, ...o,
});
const sign = (obj: unknown) => { const raw = enc(JSON.stringify(obj, null, 2)); return { raw, sig: ed25519.sign(raw, sk) }; };
const check = (raw: Uint8Array, sig: Uint8Array, installed = 10501, key = pk) =>
  U.checkForUpdate({ fetchManifest: async () => raw, fetchSignature: async () => b64(sig), installedVersionCode: installed, pubkeyHex: key });

test('Signatur: gültig → Update verfügbar', async () => {
  const { raw, sig } = sign(manifest());
  const r = await check(raw, sig);
  assert.equal(r.status, 'available');
  if (r.status === 'available') assert.equal(r.manifest.versionName, '1.0.6');
});

test('Signatur: ein verändertes Byte, falscher Schlüssel, kaputte Signatur → abgelehnt', async () => {
  const { raw, sig } = sign(manifest());
  const bad = raw.slice(); bad[10] ^= 1;
  await assert.rejects(() => check(bad, sig), /UPDATE_SIG_INVALID/);
  const other = bytesToHex(ed25519.getPublicKey(ed25519.utils.randomSecretKey()));
  await assert.rejects(() => check(raw, sig, 10501, other), /UPDATE_SIG_INVALID/);
  await assert.rejects(() => check(raw, sig.slice(0, 63)), /UPDATE_SIG_FORMAT/);
  await assert.rejects(() => U.checkForUpdate({ fetchManifest: async () => raw, fetchSignature: async () => 'kein base64!', installedVersionCode: 1, pubkeyHex: pk }), /UPDATE_SIG_FORMAT/);
  await assert.rejects(() => check(new Uint8Array(0), sig), /UPDATE_MANIFEST_SIZE/);
  await assert.rejects(() => check(new Uint8Array(20000), sig), /UPDATE_MANIFEST_SIZE/);
});

test('Signatur gilt über die rohen Bytes (Umformatieren ohne neue Signatur wird abgelehnt)', async () => {
  const { raw, sig } = sign(manifest());
  const pretty = enc(JSON.stringify(JSON.parse(new TextDecoder().decode(raw))));
  await assert.rejects(() => check(pretty, sig), /UPDATE_SIG_INVALID/);
});

test('Version: älter / gleich / neuer', async () => {
  assert.equal(U.isNewer(10600, 10501), true);
  assert.equal(U.isNewer(10501, 10501), false);
  assert.equal(U.isNewer(10500, 10501), false);
  const m = sign(manifest({ versionCode: 10501 }));
  assert.equal((await check(m.raw, m.sig)).status, 'uptodate');
  const o = sign(manifest({ versionCode: 10400 }));
  assert.equal((await check(o.raw, o.sig)).status, 'uptodate');
});

test('Manifest: falsches Paket, schlechte Felder → abgelehnt (auch wenn korrekt signiert)', async () => {
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ package: 'com.evil.app' }, /UPDATE_PACKAGE/],
    [{ versionCode: '10600' }, /UPDATE_MANIFEST_FORMAT/],
    [{ versionCode: 1.5 }, /UPDATE_MANIFEST_FORMAT/],
    [{ versionName: '<script>' }, /UPDATE_MANIFEST_FORMAT/],
    [{ sha256: 'xyz' }, /UPDATE_MANIFEST_FORMAT/],
    [{ sha256: 'A'.repeat(64) }, /UPDATE_MANIFEST_FORMAT/],
    [{ size: 10 }, /UPDATE_SIZE/],
    [{ size: 151 * 1024 * 1024 }, /UPDATE_SIZE/],
    [{ issuedAt: 'gestern' }, /UPDATE_MANIFEST_FORMAT/],
    [{ notes: { de: 'x' } }, /UPDATE_MANIFEST_FORMAT/],
    [{ notes: { de: 'x'.repeat(2000), en: 'y' } }, /UPDATE_MANIFEST_FORMAT/],
  ];
  for (const [o, re] of cases) { const s = sign(manifest(o)); await assert.rejects(() => check(s.raw, s.sig), re, JSON.stringify(o).slice(0, 60)); }
  const arr = enc('[1,2]'); await assert.rejects(() => check(arr, ed25519.sign(arr, sk)), /UPDATE_MANIFEST_FORMAT/);
  const junk = enc('kein json'); await assert.rejects(() => check(junk, ed25519.sign(junk, sk)), /UPDATE_MANIFEST_FORMAT/);
});

test('APK-Adresse: nur https + fester Host + .apk', () => {
  const ok = `https://${UPDATE_HOST}/update/android/x.apk`;
  assert.equal(U.isAllowedApkUrl(ok), true);
  for (const bad of [
    `http://${UPDATE_HOST}/x.apk`, `https://evil.example/x.apk`, `https://${UPDATE_HOST}.evil.example/x.apk`,
    `https://evil.example@${UPDATE_HOST}/x.apk`, `https://${UPDATE_HOST}:8443/x.apk`, `https://${UPDATE_HOST}/x.apk?a=1`,
    `https://${UPDATE_HOST}/x.apk#f`, `https://${UPDATE_HOST}/x.zip`, `https://${UPDATE_HOST}/../x.apk`, `https://${UPDATE_HOST}//x.apk`,
    `ftp://${UPDATE_HOST}/x.apk`, `javascript:alert(1)`, '', `https://${UPDATE_HOST}/` + 'a'.repeat(300) + '.apk',
  ]) assert.equal(U.isAllowedApkUrl(bad), false, bad);
  assert.equal(U.isAllowedApkUrl(undefined as any), false);
});

test('Manifest mit fremder APK-Adresse wird abgelehnt', async () => {
  const s = sign(manifest({ apkUrl: 'https://evil.example/kallubi.apk' }));
  await assert.rejects(() => check(s.raw, s.sig), /UPDATE_URL/);
});

test('APK-Prüfung: Größe und SHA-256 (in Teilen)', async () => {
  const data = new Uint8Array(3_500_000).map((_, i) => (i * 31) % 251);
  const good = { sha256: bytesToHex(sha256(data)), size: data.length };
  let reads = 0;
  const reader = async (p: number, l: number) => { reads++; return data.slice(p, p + l); };
  await U.verifyDownloadedApk(good, data.length, reader);
  assert.equal(reads, 4);
  await assert.rejects(() => U.verifyDownloadedApk({ ...good, size: good.size + 1 }, data.length, reader), /UPDATE_SIZE_MISMATCH/);
  await assert.rejects(() => U.verifyDownloadedApk({ ...good, sha256: 'b'.repeat(64) }, data.length, reader), /UPDATE_HASH_MISMATCH/);
  const flipped = data.slice(); flipped[1_234_567] ^= 1;
  await assert.rejects(() => U.verifyDownloadedApk(good, data.length, async (p, l) => flipped.slice(p, p + l)), /UPDATE_HASH_MISMATCH/);
  await assert.rejects(() => U.verifyDownloadedApk(good, data.length, async () => new Uint8Array(5)), /UPDATE_FILE_READ/);
});

test('24-h-Takt', () => {
  const H = 3600_000, now = 1_800_000_000_000;
  assert.equal(U.shouldAutoCheck(null, now), true);
  assert.equal(U.shouldAutoCheck(now - 23 * H, now), false);
  assert.equal(U.shouldAutoCheck(now - 24 * H, now), true);
  assert.equal(U.shouldAutoCheck(now + H, now), false);
  assert.equal(U.shouldAutoCheck(null, now, false), false);
  assert.equal(U.shouldAutoCheck(NaN, now), true);
});

test('Fehlertexte: DE/EN, ohne technische Details', () => {
  for (const code of ['UPDATE_SIG_INVALID', 'UPDATE_HASH_MISMATCH', 'UPDATE_SIZE_MISMATCH', 'UPDATE_URL', 'UPDATE_PACKAGE']) {
    const e = new U.UpdateError(code);
    assert.match(U.updateErrorText(true, e), /Nichts wurde installiert|nichts wurde installiert/);
    assert.match(U.updateErrorText(false, e), /[Nn]othing was installed/);
  }
  assert.match(U.updateErrorText(true, new Error('fetch failed ECONNRESET')), /Verbindung/);
});

test('Festgenagelter öffentlicher Schlüssel: 32 Byte; kein privater Schlüssel im Quellcode', () => {
  assert.match(UPDATE_PUBKEY_HEX, /^[0-9a-f]{64}$/);
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  for (const f of walk(path.resolve(__dirname, '..', 'src'))) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /BEGIN (OPENSSH |EC |RSA )?PRIVATE KEY/, f);
});

test('Installierter versionCode in app.json passt zur Prüfung (Quelle der Wahrheit)', () => {
  const app = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'app.json'), 'utf8'));
  assert.ok(Number.isInteger(app.expo.android.versionCode));
});
