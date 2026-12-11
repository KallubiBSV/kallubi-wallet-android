/**
 * RC2 1.0.4 (2.12.2026): Englische Pfad-Etiketten der Wiederherstellung dürfen kein Deutsch enthalten („u. a.“, Konto, Identität …).
 * Die deutschen Etiketten bleiben unverändert; die Anzeige wählt nach Sprache.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { FAMILIES } from '../src/services/restore';

const GERMAN = /u\. ?a\.|Konto|Identität|kein |Wechselgeld|Standard“|\bund\b.*\bweitere/;

describe('RC2-Fix 2.12.: Pfad-Etiketten EN', () => {
  test('jede Familie mit deutschem Etikett hat ein englisches ohne Deutsch', () => {
    for (const f of FAMILIES) {
      if (GERMAN.test(f.label)) {
        assert.ok(f.labelEn, 'labelEn fehlt: ' + f.id);
      }
      if (f.labelEn) assert.ok(!GERMAN.test(f.labelEn), 'Deutsch im EN-Etikett: ' + f.id + ' → ' + f.labelEn);
    }
  });
  test('"u. a." steht in keinem englischen Etikett; Pfad bleibt sichtbar', () => {
    const a = FAMILIES.find((f) => f.id === 'bip44-0')!;
    const b = FAMILIES.find((f) => f.id === 'bip44-236')!;
    assert.match(a.labelEn!, /and others \(m\/44'\/0'\/0'\)/);
    assert.match(b.labelEn!, /and others \(m\/44'\/236'\/0'\)/);
  });
  test('Anzeige wählt nach Sprache (DE bleibt deutsch)', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'app', 'restore.tsx'), 'utf8');
    assert.match(src, /lang === 'DE' \? p\.label : \(p\.labelEn \?\? p\.label\)/);
    assert.match(FAMILIES.find((f) => f.id === 'bip44-0')!.label, /u\. a\./);
  });
});
