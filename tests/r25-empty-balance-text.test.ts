/** Nachtrag 6: Hinweis „Noch kein Guthaben“ muss als EIN Text in <Text> stehen – zwei Roh-Strings stürzen nativ ab. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = __dirname + '/..';
const read = (f: string) => fs.readFileSync(root + '/' + f, 'utf8');

test('Übersicht, Saldo 0: Hinweis ist ein zusammengeführter String, kein }{ neben FEATURES.SWAP', () => {
  const ov = read('src/app/(tabs)/overview.tsx');
  const m = /spendable === 0 && !loading \? \([\s\S]*?<\/Notice>/.exec(ov);
  assert.ok(m, 'Leer-Hinweis nicht gefunden');
  const block = m[0];
  assert.doesNotMatch(block, /}\s*\{FEATURES\.SWAP/, 'zwei aneinandergehängte JSX-Ausdrücke würden außerhalb von <Text> landen');
  assert.match(block, /\+\s*\(FEATURES\.SWAP/);
  assert.match(block, /testID="ov-empty-hint"/);
  assert.match(block, /Noch kein Guthaben/);
  assert.match(block, /No balance yet/);
  assert.match(block, /Starte mit „Empfangen“/);
  assert.match(block, /Start with “Receive”/);
  assert.match(block, /oder nutze „Kaufen“/);
  assert.match(block, /or use “Buy”/);
});

test('Notice.noticeBody legt einzelne und aneinandergehängte Roh-Strings in <Text>', () => {
  const ui = read('src/components/ui.tsx');
  assert.match(ui, /export function noticeBody/);
  assert.match(ui, /Array\.isArray\(children\)/);
  assert.match(ui, /parts\.join\(''\)/);
  assert.match(ui, /\{noticeBody\(children\)\}/);
  // gemischte Kinder (z. B. Banner mit Knöpfen) bleiben unverändert
  assert.match(ui, /return children;/);
});
