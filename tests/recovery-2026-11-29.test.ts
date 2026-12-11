/**
 * r21 – Wiederherstellungs-Prüfung 29.11.2026: Seed + Sicherungsdatei, Android ↔ Desktop.
 * Nur Wegwerf-Seeds (zur Laufzeit erzeugt) und „abandon … about“. Kein Netz. Desktop-Code aus dem Nachbarordner (sonst übersprungen).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMnemonic, deriveAddress, seedBytes, validateMnemonic } from '../src/services/wallet';
import { FAMILIES, HdDeriver, SINGLE_PATHS, detectInput, gapFor, seedTypeOf } from '../src/services/restore';
import { encryptSeed, decryptSeed } from '../src/services/crypto';
import { parseImportFile, unpackSecret } from '../src/services/importFile';
import { looksLikeSecret, seedWordsOf } from '../src/services/secretLike';
import { setActiveNetwork } from '../src/services/network';
import { desktopFile } from './_desktop';

const ABANDON = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const spec = (m: string, p: string) => crypto.pbkdf2Sync(Buffer.from(m.normalize('NFKD'), 'utf8'), Buffer.from(('mnemonic' + p).normalize('NFKD'), 'utf8'), 2048, 64, 'sha512').toString('hex');
const D = desktopFile('wallet-store.cjs', true);

test('r21: BIP39-Seed (Android) = Spezifikation, auch Unicode-/Leerzeichen-Passphrasen und 12–24 Wörter', () => {
  assert.equal(spec(ABANDON, 'TREZOR'), 'c55257c360c07c72029aebc1b53c05ed0362ada38ead3e3e9efa3708e53495531f09a6987599d18264c1e1c92f2cf141630c7a3c4ab7c81b2f001698e7463b04');
  for (const w of [12, 24] as const) {
    const m = createMnemonic(w);
    for (const p of ['', 'TREZOR', ' leer ', 'Straße', 'e\u0301', '\u00e9', '🔑']) assert.equal(Buffer.from(seedBytes(m, p)).toString('hex'), spec(m, p));
  }
});

test('r21: Seed-Prüfung Android = Desktop (Prüfsumme, Wortzahl, unbekannte Wörter, Groß/klein, Leerzeichen, Unicode)', (t) => {
  const sc = desktopFile('wallet-seedcheck.cjs', true);
  if (!sc) { t.skip('Desktop-Quelle fehlt'); return; }
  const seedcheck = require(sc);
  const WL: string[] = require(path.join(path.dirname(sc), 'node_modules', 'bip39')).wordlists.english;
  for (let i = 0; i < 600; i++) {
    const n = [12, 15, 18, 21, 24][i % 5];
    const w = Array.from({ length: n }, () => WL[crypto.randomInt(2048)]).join(' ');
    // r23: Desktop checkSeed.ok gilt auch für ElectrumSV-Standard-Seeds → BIP39-Teil über seedType vergleichen, Gesamt über seedTypeOf
    const c = seedcheck.checkSeed(w);
    assert.equal(validateMnemonic(w), c.seedType === 'bip39' || c.seedType === 'both', w.split(' ').length + ' Wörter');
    assert.equal(seedTypeOf(w), c.seedType, 'Seed-Art ' + w.split(' ').length + ' Wörter');
  }
  const m = createMnemonic(12); const ws = m.split(' ');
  for (const v of [m.toUpperCase(), '  ' + ws.join('   ') + '  ', ws.join('\n'), ws.join('\u00a0'), ws.join(' \u200b'), m.replace(/a/g, '\uff41'), ws.slice(1).join(' '), [ws[1], ws[0], ...ws.slice(2)].join(' ')]) {
    assert.equal(validateMnemonic(v), ['bip39', 'both'].includes(seedcheck.checkSeed(v).seedType));
  }
  // Android nimmt zusätzlich nummerierte Listen an (cleanSeedText) – das Ergebnis ist derselbe Seed
  assert.equal(detectInput(ws.map((x, i) => (i + 1) + '. ' + x).join('\n')).seed, m);
});

test('r21: Adressen Android = Desktop für ALLE Pfade beider Wallets (Empfang + Wechselgeld, Index 0–4, Main+Test, Passphrase)', (t) => {
  const df = desktopFile('wallet-derive.cjs', true); const pf = desktopFile('wallet-paths.cjs', true);
  if (!df || !pf) { t.skip('Desktop-Quelle fehlt'); return; }
  const derive = require(df); const dpaths = require(pf);
  const plan = new Set<string>(SINGLE_PATHS);
  FAMILIES.forEach((f) => f.chains.forEach((c) => { for (let i = 0; i < 5; i++) plan.add(`${f.base}/${c}/${i}`); }));
  dpaths.TEMPLATES.forEach((x: any) => { if (x.kind === 'single') plan.add(x.path); else x.chains.forEach((c: number) => { for (let i = 0; i < 5; i++) plan.add(`${x.base}/${c}/${i}`); }); });
  for (const [m, pp] of [[ABANDON, ''], [createMnemonic(24), 'Ü 13. Wort ']] as const) {
    for (const net of ['main', 'test'] as const) {
      const d = new HdDeriver(m, pp, net);
      for (const p of plan) {
        const want = p === 'kallubi' ? derive.deriveKallubi(m, pp, net).address : derive.deriveBip32(m, pp, p, net).address;
        assert.equal(d.address(p), want, p);
        assert.equal(deriveAddress(m, p, pp, net), want, p);
      }
    }
  }
});

test('r22: Such-Pfade Desktop = Android – gleiche Ketten, gleiche Reihenfolge, gleiches Gap je Kette (Vorschlag 2 umgesetzt)', (t) => {
  const pf = desktopFile('wallet-paths.cjs', true);
  if (!pf) { t.skip('Desktop-Quelle fehlt'); return; }
  const dpaths = require(pf);
  const desk: string[] = []; const and: string[] = [];
  dpaths.TEMPLATES.forEach((x: any) => { if (x.kind === 'single') desk.push(x.path); else x.chains.forEach((c: number) => desk.push(`${x.base}/${c} gap ${dpaths.gapFor(x, c, 200)}`)); });
  FAMILIES.forEach((f) => f.chains.forEach((c) => and.push(`${f.base}/${c} gap ${gapFor(f, c)}`))); SINGLE_PATHS.forEach((p) => and.push(p));
  assert.deepEqual(and, desk); // gleiche Liste in gleicher Reihenfolge (Reihenfolge entscheidet bei Gleichstand die Empfangsadresse)
});

test('r21: Zwischenablage – gleiche Regel wie Desktop (auch nummerierte/Komma-Listen, Seed mit Tippfehler)', (t) => {
  const g = desktopFile('wallet-guard.cjs', true);
  const w = createMnemonic(12).split(' ');
  const cases = [w.join(' '), w.map((x, i) => (i + 1) + '. ' + x).join('\n'), w.map((x, i) => (i + 1) + ') ' + x).join(' '), w.join(', '), [...w.slice(0, 11), w[0] === 'zoo' ? 'abandon' : 'zoo'].join(' '), w.slice(0, 11).join(' '),
    '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA', 'Bitte 1. Miete, 2. Strom, 3. Wasser zahlen', 'hallo'];
  const want = [true, true, true, true, true, true, false, false, false];
  cases.forEach((c, i) => assert.equal(looksLikeSecret(c), want[i], 'Fall ' + i));
  assert.deepEqual(seedWordsOf('1. a\n2) b, c'), ['a', 'b', 'c']);
  if (!g) { t.skip('Desktop-Quelle fehlt'); return; }
  const guard = require(g);
  cases.forEach((c, i) => assert.equal(guard.isSecretLike(c), want[i], 'Desktop Fall ' + i));
});

test('r21: Sicherung Desktop → Android und Android → Desktop (Seed, Passphrase mit Leerzeichen, Pfad); Manipulation/Abschneiden abgelehnt', (t) => {
  if (!D) { t.skip('Desktop-Quelle fehlt'); return; }
  const oldHome = process.env.HOME;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kallubi-r21-'));
  process.env.HOME = home; process.env.USERPROFILE = home;
  try {
    const store = require(D);
    const PW = 'r21-test-passwort-123';
    setActiveNetwork('main');
    // Desktop → Android
    const m = createMnemonic(24);
    const w = store.saveNewWallet('R21', PW, m, ' pp ', 'main', 'bip44', "m/44'/236'/0'/0/0");
    const enc = JSON.parse(fs.readFileSync(path.join(home, '.kallubi-bsv-wallet', 'wallets', 'main', w.id + '.enc.json'), 'utf8'));
    const file = JSON.stringify({ type: 'kallubi-wallet-export', network: 'main', name: 'R21', address: w.address, knownPaths: [], ...enc });
    const r = parseImportFile(file, PW, []);
    assert.equal(r.wallets.length, 1);
    assert.equal(r.wallets[0].address, w.address);
    assert.equal(r.wallets[0].path, "m/44'/236'/0'/0/0");
    const sec = unpackSecret(decryptSeed(r.wallets[0].encryptedMnemonic, PW));
    assert.equal(sec.passphrase, ' pp ');
    assert.equal(sec.mnemonic, m);
    assert.throws(() => parseImportFile(file, 'falsch-falsch-123', []), /Falsches Passwort/);
    for (const frac of [0.3, 0.8, 0.99]) assert.throws(() => parseImportFile(file.slice(0, Math.floor(file.length * frac)), PW, []));
    const flip = (s: string, i: number) => s.slice(0, i) + (parseInt(s[i], 16) ^ 1).toString(16) + s.slice(i + 1);
    for (const f of ['salt', 'iv', 'tag', 'data']) assert.throws(() => parseImportFile(JSON.stringify({ ...enc, [f]: flip(enc[f], 3) }), PW, []));
    // Android → Desktop
    const m2 = createMnemonic(12);
    const entry = { id: '../../evil', name: 'A\u202eB', address: deriveAddress(m2, "m/0'/0/0", 'x', 'main'), path: "m/0'/0/0", encryptedMnemonic: encryptSeed(JSON.stringify({ mnemonic: m2, passphrase: 'x' }), PW), createdAt: 1, network: 'main' };
    const imp = store.importAndroidBackup([entry], PW, '', 'main');
    assert.equal(imp.imported.length, 1);
    assert.equal(imp.imported[0].address, entry.address);
    assert.match(imp.imported[0].id, /^w_[a-z0-9]+_[0-9a-f]+$/);
    assert.ok(!/\u202e/.test(imp.imported[0].name));
    const s = store.unlockWallet(imp.imported[0].id, PW, 'main');
    assert.equal(s.passphrase, 'x'); assert.equal(s.derivationPath, "m/0'/0/0");
    assert.throws(() => store.importAndroidBackup([{ ...entry, address: deriveAddress(m2, "m/0'/0/0", '', 'main') }], PW, '', 'main'), /IMPORT_MISMATCH/);
  } finally {
    process.env.HOME = oldHome; process.env.USERPROFILE = oldHome;
  }
});
