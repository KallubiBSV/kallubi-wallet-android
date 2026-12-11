/**
 * Entscheidung 2026-11: In Tests, Skripten und Prüfvektoren steht als Seed NUR der offizielle BIP39-Testvektor
 * „abandon … about“. Andere Seeds (auch weitere offizielle Vektoren) entstehen höchstens zur Laufzeit als Wegwerf-Seeds.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(__dirname, '..');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const WL = new Set<string>(require(path.join(path.dirname(require.resolve('@bsv/sdk')), 'src/compat/bip-39-wordlist-en.js')).wordList.value);
const ABC = [...Array(11).fill('abandon'), 'about'].join(' ');
// r23 (Freigabe Kallubi 29.11. 12:48, „gegen die offiziellen ElectrumSV-Testvektoren prüfen“): zusätzlich erlaubt sind NUR die öffentlichen
// Electrum-Testvektoren aus spesmilo/electrum 4.0.3 tests/test_wallet_vertical.py (test_electrum_seed_standard) und
// tests/test_mnemonic.py (SEED_TEST_CASES english) – gleiche Liste wie Desktop r18. Nie mit Geld benutzen.
const OFFICIAL = [
  'cycle rocket west magnet parrot shuffle foot correct salt library feed song',
  'wild father tree among universe such mobile favorite target dynamic credit identify',
];

function files(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules') out.push(...files(f)); } else if (/\.(ts|tsx|js|cjs|mjs|json|py|sh|md)$/.test(e.name)) out.push(f);
  }
  return out;
}
/** Folgen von ≥ 12 Wörtern der BIP39-Liste (Trenner: Leerraum, Komma, Zeilenumbruch, Anführungszeichen) */
function seedRuns(text: string): string[] {
  const runs: string[] = [];
  let run: string[] = [];
  const flush = () => { if (run.length >= 12) runs.push(run.join(' ')); run = []; };
  for (const tok of text.toLowerCase().split(/([a-z]+)/)) {
    if (/^[a-z]+$/.test(tok)) { if (WL.has(tok)) run.push(tok); else flush(); } else if (!/^[\s,'"`\\n]*$/.test(tok)) flush();
  }
  flush();
  return runs;
}

test('Tests/Skripte/Vektoren enthalten als Seed nur „abandon … about“', () => {
  assert.equal(WL.size, 2048);
  assert.deepEqual(seedRuns(`'${ABC}'`), [ABC]);
  assert.equal(seedRuns([...Array(11).fill('zoo'), 'wrong'].join(' ')).length, 1, 'Selbsttest erkennt andere Seeds');
  const bad: string[] = [];
  for (const d of ['tests', 'scripts']) for (const f of files(path.join(ROOT, d))) {
    for (const r of seedRuns(fs.readFileSync(f, 'utf8'))) {
      if (!OFFICIAL.reduce((x, o) => x.split(o).join(' '), r).trim()) continue; // nur offizielle Electrum-Vektoren
      const ws = r.split(' ');
      // erlaubt: genau „abandon … about“ (ggf. von Nachbarwörtern umgeben, z. B. „seed abandon … about“)
      const i = r.indexOf(ABC);
      const rest = i < 0 ? r : (r.slice(0, i) + r.slice(i + ABC.length)).trim();
      if (i < 0 || rest.split(' ').filter(Boolean).length > 3 || ws.length > 15) bad.push(path.relative(ROOT, f) + ': ' + ws.slice(0, 2).join(' ') + ' … ' + ws.slice(-2).join(' '));
    }
  }
  assert.deepEqual(bad, []);
});
