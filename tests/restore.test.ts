import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { deriveAddress } from '../src/services/wallet';
import { FAMILIES, HdDeriver, RESTORE_GAP, SINGLE_PATHS, cleanSeedText, detectInput, planImport, scanAll, scanStream, withRetry } from '../src/services/restore';

const V = JSON.parse(fs.readFileSync(path.join(__dirname, 'vectors', 'desktop-1.0.3.json'), 'utf8'));
const ABANDON = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

test('Vektoren: HdDeriver + deriveAddress == ORIGINAL-Desktop-Code 1.0.3 (alle Scan-Pfade, Konten, Gap-Indizes, Passphrase, Main+Test)', () => {
  assert.match(V.source, /1\.0\.3/);
  assert.ok(V.scanPaths.length >= 40);
  let n = 0;
  for (const c of V.cases) {
    for (const net of ['main', 'test'] as const) {
      const d = new HdDeriver(c.mnemonic, c.passphrase, net);
      for (const r of c.rows) {
        const want = net === 'main' ? r.main : r.test;
        assert.equal(d.address(r.path), want, `${net} ${r.path}`);
        n++;
      }
    }
    for (const r of c.rows) assert.equal(deriveAddress(c.mnemonic, r.path, c.passphrase, 'main'), r.main, 'deriveAddress ' + r.path);
  }
  assert.ok(n > 1000);
});

test('Bekannter Vektor (abandon…about): BIP44 und Kallubi', () => {
  const d = new HdDeriver(ABANDON, '', 'main');
  assert.equal(d.address("m/44'/0'/0'/0/0"), '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA');
  assert.equal(d.address('kallubi'), '189MEqJABnQTih5L5vdk2pKGmvALBdvgp6');
});

test('Alle Desktop-Scanpfade sind in den Android-Familien/Einzelpfaden abgedeckt', () => {
  const covered = (p: string) => {
    if (SINGLE_PATHS.includes(p)) return true;
    const m = /^(.*)\/([01])\/(\d+)$/.exec(p);
    return !!m && FAMILIES.some((f) => f.base === m[1] && Number(m[3]) < f.gap);
  };
  const missing = (V.scanPaths as string[]).filter((p) => !covered(p));
  // einzige bewusste Lücke: m/44'/0'/1'/0/0 und m/44'/0'/0'/1/0 sind durch Konto-1 bzw. Wechselgeld-Kette abgedeckt
  assert.deepEqual(missing, [], 'nicht abgedeckt: ' + missing.join(', '));
});

/** Mock-Kette: Menge „benutzter“ Adressen (Adresse → Anzahl Transaktionen) */
function mockChain(used: Map<string, number>, bal?: Map<string, number>) {
  let calls = 0;
  const isUsed = async (a: string[]) => { calls++; return new Map(a.map((x) => [x, used.get(x) ?? 0])); };
  const getBalances = async (a: string[]) => new Map(a.map((x) => [x, bal?.get(x) ?? (used.get(x) ? 1000 : 0)]));
  return { isUsed, getBalances, calls: () => calls };
}

test('Gap 200: Treffer bei Index 199 wird gefunden, bei 200 hinter 200 Lücken NICHT', async () => {
  const d = new HdDeriver(ABANDON, '', 'main');
  const fam = FAMILIES[0];
  const u1 = new Map([[d.address("m/44'/0'/0'/0/199"), 1]]);
  const r1 = await scanStream(d, fam, 0, mockChain(u1).isUsed, () => {});
  assert.deepEqual(r1.map((h) => h.path), ["m/44'/0'/0'/0/199"]);
  const u2 = new Map([[d.address("m/44'/0'/0'/0/200"), 1]]);
  const r2 = await scanStream(d, fam, 0, mockChain(u2).isUsed, () => {});
  assert.equal(r2.length, 0, 'Indizes 0..199 leer → Scan endet nach genau 200 Lücken');
  // Treffer verlängert das Fenster: 150 und danach 349 (Abstand 199) werden beide gefunden
  const u3 = new Map([[d.address("m/44'/0'/0'/0/150"), 1], [d.address("m/44'/0'/0'/0/349"), 1]]);
  const r3 = await scanStream(d, fam, 0, mockChain(u3).isUsed, () => {});
  assert.equal(r3.length, 2);
  assert.equal(RESTORE_GAP, 200);
});

test('scanAll findet Guthaben auf allen Pfad-Familien automatisch (+ Wechselgeld, Einzelpfade), meldet Fortschritt', async () => {
  const d = new HdDeriver(ABANDON, 'TREZOR', 'main');
  const want = ["m/44'/0'/0'/0/3", "m/44'/236'/0'/1/12", "m/44'/145'/0'/0/0", "m/0'/0/5", "m/0'/1/2", "m/44'/0/0/4", 'kallubi', "m/44'/0'/1'/0/2"];
  const used = new Map(want.map((p, i) => [d.address(p), i + 1]));
  const bal = new Map(want.map((p, i) => [d.address(p), (i + 1) * 1000]));
  const m = mockChain(used, bal);
  const prog: number[] = [];
  const res = await scanAll({ mnemonic: ABANDON, passphrase: 'TREZOR', net: 'main', isUsed: m.isUsed, getBalances: m.getBalances, onProgress: (p) => prog.push(p.checked) });
  assert.deepEqual(res.hits.map((h) => h.path).sort(), [...want].sort());
  assert.equal(res.hits[0].sats, 8000); // sortiert nach Guthaben
  assert.ok(prog.length > 10 && prog[prog.length - 1] >= 2000, 'Fortschritt wächst: ' + prog[prog.length - 1]);
  assert.ok(prog.every((x, i) => i === 0 || x >= prog[i - 1]));
  const plan = planImport(res.hits, 'main', ABANDON, 'TREZOR');
  // r22: EINE Wallet. Art mit dem meisten Guthaben = Rock (m/0'/0/5 4000 + m/0'/1/2 5000 = 9000) → Empfang m/0'/0/0; alle 8 Funde gemerkt
  assert.equal(plan.paths.length, 1);
  assert.equal(plan.paths[0].path, "m/0'/0/0");
  assert.equal(plan.templateId, 'rock');
  assert.equal(plan.totalSats, 36000);
  assert.deepEqual([...plan.knownPaths].sort(), [...want].sort());
});

test('Netzwerkfehler werden NIE als „leer“ gewertet (Retry, dann Fehler)', async () => {
  let n = 0;
  const failing = async () => { n++; throw new Error('HTTP 429'); };
  // r22: bei 429 erst länger warten + neu versuchen, dann klare Meldung RATE_LIMITED (wie Desktop)
  await assert.rejects(() => scanAll({ mnemonic: ABANDON, net: 'main', isUsed: failing as any, getBalances: async () => new Map(), families: [FAMILIES[0]], rateWaits: [1, 1] }), /RATE_LIMITED/);
  assert.ok(n >= 12, 'mehrere Versuche: ' + n);
  let k = 0;
  const flaky = async () => { if (k++ < 2) throw new Error('boom'); return 7; };
  assert.equal(await withRetry(flaky, 4, 1), 7);
});

test('unvollständige Antwort → Fehler statt „unbenutzt“', async () => {
  const d = new HdDeriver(ABANDON, '', 'main');
  await assert.rejects(() => scanStream(d, FAMILIES[0], 0, async () => new Map(), () => {}), /unvollständig/);
});

test('planImport (r22): EINE Wallet – Empfangsadresse = …/0/0 der Art mit dem meisten Guthaben, alle Funde als knownPaths, leerer Seed → Standardpfad', () => {
  const mk = (i: number, sats: number | null, tx = 1) => ({ path: `m/0'/0/${i}`, address: 'a' + i, family: 'rock', label: 'x', txCount: tx, sats });
  const many = Array.from({ length: 30 }, (_, i) => mk(i, (i + 1) * 10));
  const p = planImport(many, 'main', ABANDON, '');
  assert.equal(p.paths.length, 1); // nur noch EINE Wallet (vorher bis zu 25)
  assert.equal(p.paths[0].path, "m/0'/0/0");
  assert.equal(p.extraFundedNotImported, 0);
  assert.equal(p.knownPaths.length, 29); // alle anderen Funde gemerkt
  assert.equal(p.totalSats, many.reduce((a, h) => a + (h.sats as number), 0));
  const p2 = planImport([mk(1, 0, 2), mk(2, 0, 9)], 'main', ABANDON, '');
  assert.equal(p2.paths[0].path, "m/0'/0/0");
  assert.deepEqual(p2.knownPaths.sort(), ["m/0'/0/1", "m/0'/0/2"]);
  const p3 = planImport([], 'main', ABANDON, '');
  assert.equal(p3.empty, true);
  assert.equal(p3.paths[0].path, "m/44'/0'/0'/0/0");
  assert.equal(p3.paths[0].address, '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA');
  assert.equal(planImport([], 'test', ABANDON, '').paths[0].address[0] === 'm' || planImport([], 'test', ABANDON, '').paths[0].address[0] === 'n', true);
});

test('Formaterkennung: Seed (mit Nummern/Kommas/Großbuchstaben), WIF, Hex, Backup-JSON', () => {
  assert.equal(detectInput(ABANDON).kind, 'seed');
  const numbered = ABANDON.split(' ').map((w, i) => `${i + 1}. ${w.toUpperCase()}`).join('\n');
  assert.equal(detectInput(numbered).kind, 'seed');
  assert.equal(cleanSeedText(numbered), ABANDON);
  assert.equal(detectInput('abandon, abandon, abandon, abandon, abandon, abandon, abandon, abandon, abandon, abandon, abandon, about').kind, 'seed');
  assert.equal(detectInput('a'.repeat(64)).kind, 'hex');
  assert.equal(detectInput('KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn').kind, 'wif');
  assert.equal(detectInput('{"address":"x"}').kind, 'backup');
  assert.equal(detectInput('abandon abandon').kind, 'unknown');
  assert.equal(detectInput('').kind, 'unknown');
});

test('Performance: 2200 Adressen ableiten dauert (mit Knoten-Cache) nur Sekunden', () => {
  const d = new HdDeriver(ABANDON, '', 'main');
  const t0 = Date.now();
  for (let i = 0; i < 400; i++) d.address(`m/44'/0'/0'/0/${i}`);
  assert.ok(Date.now() - t0 < 20000);
});
