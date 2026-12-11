/**
 * r13 (security review by sirdeggen, SEC-07): the APK stray-file scan must fail on anything that does not belong in a package
 * (encrypted wallet files, seed files, keys, dev scripts, blobs under innocent names) and pass on a clean package.
 * Builds tiny throw-away zip files; no network.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const SCRIPT = path.resolve(__dirname, '..', 'scripts', 'scan-apk-contents.py');
const BLOB = JSON.stringify({ v: 2, salt: 'aa', iv: 'bb', tag: 'cc', data: 'dd' });

function makeApk(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-apk-'));
  const out = path.join(dir, 'a.apk');
  const py = 'import zipfile,json,sys\nz=zipfile.ZipFile(sys.argv[1],"w")\nfor k,v in json.load(open(sys.argv[2])).items(): z.writestr(k,v)\nz.close()\n';
  fs.writeFileSync(path.join(dir, 'files.json'), JSON.stringify(files));
  fs.writeFileSync(path.join(dir, 'mk.py'), py);
  const r = spawnSync('python3', [path.join(dir, 'mk.py'), out, path.join(dir, 'files.json')]);
  assert.equal(r.status, 0, String(r.stderr));
  return out;
}
const CLEAN: Record<string, string> = {
  'AndroidManifest.xml': '<manifest/>',
  'classes.dex': 'dex\n035\0',
  'assets/index.android.bundle': 'var a=1;',
  'resources.arsc': 'x',
  'META-INF/NOTICE.md': 'third party notice',
  'lib/arm64-v8a/libhermes.so': 'ELF',
};
const run = (apk: string) => spawnSync('python3', [SCRIPT, apk], { encoding: 'utf8' });

test('APK scan: clean package passes', () => {
  const r = run(makeApk(CLEAN));
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^OK:/);
});

test('APK scan: each stray file fails the scan (name rules)', () => {
  const bad = ['wallet.enc.json', 'wallet.enc.json.seed-neu', 'x.enc.json', 'my-seed.txt', 'wallet-backup.json', '.env', '.env.local', 'release.keystore', 'a.jks', 'a.pem', 'k.wif',
    'hd-boot.js.bak-x', 'main.js.bak', 'step1.mjs', 'build.sh', 'x.py', 'apply-sweep-102.js', 'test-core.mjs', 'index.android.bundle.map', 'src/app.tsx', 'tests/a.js', 'scripts/b.js', 'docs/c.md', 'package.json', 'README.md'];
  for (const name of bad) {
    const r = run(makeApk({ ...CLEAN, ['assets/' + name]: 'x' }));
    assert.equal(r.status, 1, name + ' was not rejected\n' + r.stdout + r.stderr);
    assert.ok(r.stderr.includes('assets/' + name), name);
  }
});

test('APK scan: content counts, not only names (blob under an innocent name, WIF, PEM, xprv); content is never printed', () => {
  const wif = 'KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn';
  const cases: Record<string, string> = {
    'assets/config.json': BLOB,
    'assets/notes.txt': 'key=' + wif,
    'assets/readme.txt': '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----',
    'assets/x.json': '{"k":"xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi"}',
  };
  for (const [name, content] of Object.entries(cases)) {
    const r = run(makeApk({ ...CLEAN, [name]: content }));
    assert.equal(r.status, 1, name);
    assert.ok(r.stderr.includes(name));
    assert.ok(!r.stderr.includes(wif) && !r.stderr.includes('"salt"') && !r.stdout.includes('xprv9s'), 'no content in output');
  }
});

test('APK scan: broken input never passes silently', () => {
  assert.notEqual(spawnSync('python3', [SCRIPT], { encoding: 'utf8' }).status, 0);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kb-apk-')), 'no.apk');
  fs.writeFileSync(f, 'not a zip');
  assert.notEqual(run(f).status, 0);
});

test('APK scan: wired into verify-release.py', () => {
  const s = fs.readFileSync(path.resolve(__dirname, '..', 'scripts', 'verify-release.py'), 'utf8');
  assert.match(s, /scan-apk-contents\.py/);
  assert.match(s, /Keine Streudateien\/Geheimnisse im Paket/);
});
