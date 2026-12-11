/** r2: Fehlermeldungen erscheinen in der gewählten Sprache. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { errText, trMsg } from '../src/i18n/errors';

import { R4_TABLES } from '../src/i18n/r4';

test('Fehler EN/DE', () => {
  assert.equal(errText('EN', new Error('Guthaben reicht nicht (inkl. Gebühr)')), 'Not enough balance (incl. fee)');
  assert.equal(errText('DE', new Error('Guthaben reicht nicht (inkl. Gebühr)')), 'Guthaben reicht nicht (inkl. Gebühr)');
  assert.equal(trMsg('EN', 'Gebühr hat sich geändert (50 → 300 sats) – bitte erneut prüfen. Es wurde nichts gesendet.'), 'Fee changed (50 → 300 sats) – please check again. Nothing was sent.');
  assert.equal(trMsg('EN', 'Eintrag 2: Falsches Passwort'), 'Entry 2: Wrong password');
  assert.equal(trMsg('DE', 'Session seed missing – log out and unlock again'), 'Seed fehlt in der Sitzung – abmelden und neu entsperren');
  assert.equal(trMsg('EN', 'etwas Unbekanntes'), 'etwas Unbekanntes');
});

test('Alle Bildschirme zeigen Fehler über errText (kein roher e.message mehr)', () => {
  const dir = path.join(__dirname, '..', 'src');
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? walk(path.join(d, f.name)) : [path.join(d, f.name)]));
  for (const f of walk(path.join(dir, 'app')).concat(walk(path.join(dir, 'components')))) {
    if (!f.endsWith('.tsx')) continue;
    const s = fs.readFileSync(f, 'utf8');
    assert.ok(!/e instanceof Error \? e\.message : String\(e\)/.test(s), 'roher Fehlertext in ' + f);
  }
});
test('r4-Texte: EN und DE haben dieselben Schlüssel, keine leeren Texte, gleiche {Platzhalter}', () => {
  const de = R4_TABLES.DE as Record<string, string>;
  const en = R4_TABLES.EN as Record<string, string>;
  assert.deepEqual(Object.keys(de).sort(), Object.keys(en).sort());
  const ph = (s: string) => (s.match(/\{[a-z]+\}/g) ?? []).sort().join(',');
  for (const k of Object.keys(de)) {
    assert.ok(de[k].trim() && en[k].trim(), k);
    assert.equal(ph(de[k]), ph(en[k]), 'Platzhalter ' + k);
  }
});

test('r4-Fehler: Codes werden verständlich, Technisches wird ersetzt, nie ein roher Code', () => {
  assert.match(errText('DE', new Error('VAULT_DATE')), /Datum/);
  assert.match(errText('EN', new Error('VAULT_TOO_MUCH')), /not freely available/);
  assert.match(errText('DE', new Error('PIN_WRONG:3')), /Noch 3 Versuch/);
  assert.match(errText('EN', new Error('PIN_LOCKED')), /deleted/);
  assert.match(errText('DE', new Error('Swap: pair_inactive')), /nicht aktiv/);
  assert.match(errText('EN', new Error('Swap: payout_mismatch')), /Nothing was sent/);
  assert.match(errText('DE', new Error('Swap: upstream')), /nicht verfügbar/);
  assert.match(errText('EN', new Error('HTTP 503')), /problem/);
  assert.match(errText('DE', new TypeError("undefined is not an object (evaluating 'x.y')")), /schiefgelaufen/);
  assert.match(errText('EN', new Error('JSON Parse error: Unexpected token')), /Something went wrong/);
  assert.equal(errText('DE', new Error('Falsches Passwort')), 'Falsches Passwort');
  // jede Regel hat DE und EN
  for (const code of ['VAULT_AMOUNT', 'VAULT_GOAL', 'VAULT_LOCKED', 'VAULT_CLOSED', 'PIN_FORMAT', 'PIN_WEAK', 'PIN_OFF', 'Swap: swap_not_configured', 'Swap: rate_limited', 'Swap: sell_disabled', 'Swap: bad_amount']) {
    const de = errText('DE', new Error(code)), en = errText('EN', new Error(code));
    assert.notEqual(de, code); assert.notEqual(en, code); assert.notEqual(de, en);
  }
});
