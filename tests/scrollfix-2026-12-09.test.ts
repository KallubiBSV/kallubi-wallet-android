/**
 * Scroll-Fix 9.12.2026 (Meldung vom echten Handy): Spar-Tresor – bei offener Tastatur (Uhrzeit-Feld) sprang die Ansicht beim
 * Hochscrollen immer wieder nach unten. Ursache: die Layout-Beobachtung (Nachtest 4.12.) maß die Knopf-Lage im FENSTER;
 * Scrollen des Nutzers verschiebt den Knopf im Fenster → galt als Layout-Änderung → run() schob zurück.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(__dirname, '..');
const safe = fs.readFileSync(path.join(root, 'src/components/safe.tsx'), 'utf8');

// Reine Nachbildung der Signatur aus safe.tsx: Fenster-Y + Scroll-Stand = Lage im Inhalt
const layKey = (inputH: number, anchorWindowY: number, scrollY: number) => Math.round(inputH) + ':' + Math.round(anchorWindowY + scrollY);
const layKeyOld = (inputH: number, anchorWindowY: number) => Math.round(inputH) + ':' + Math.round(anchorWindowY);

test('Scroll-Fix: Scrollen des Nutzers bei offener Tastatur ändert die Layout-Signatur NICHT (alter Weg: Änderung → Rücksprung)', () => {
  const h = 48; const btn0 = 900;
  for (const dy of [20, 80, 150, 300, -40]) {
    // Nutzer scrollt um dy → alles im Inhalt wandert im Fenster um -dy
    const btn1 = btn0 - dy;
    assert.equal(layKey(h, btn1, dy), layKey(h, btn0, 0), 'neu: gleich bei dy=' + dy);
    if (dy !== 0) assert.notEqual(layKeyOld(h, btn1), layKeyOld(h, btn0), 'alt: Änderung bei dy=' + dy);
  }
});

test('Scroll-Fix: wachsendes Feld (Seed mehrzeilig) wird weiter erkannt – auch wenn gleichzeitig gescrollt wurde', () => {
  // Feld wächst um 120 px → Knopf darunter rückt im Inhalt um 120 nach unten
  assert.notEqual(layKey(170, 1020, 0), layKey(50, 900, 0));
  assert.notEqual(layKey(170, 1020 - 60, 60), layKey(50, 900, 0));
});

test('Scroll-Fix: Quelltext – Signatur mit Scroll-Stand, Ziehen des Nutzers sperrt automatisches Hochschieben, Rücksetzen bei Tastatur zu/Feldwechsel', () => {
  assert.match(safe, /const lay = Math\.round\(h\) \+ ':' \+ Math\.round\(by \+ offY\.current\);/);
  assert.match(safe, /if \(d > 0 && !userDragged\.current\) \{ offY\.current \+= d; sv\.scrollTo/);
  assert.match(safe, /onScrollBeginDrag=\{\(\) => \{\s*[^]*?if \(!kbOpen\.current\) return;\s*userDragged\.current = true;\s*liftTimers\.current\.forEach\(clearTimeout\)/);
  assert.match(safe, /keyboardDidHide', \(\) => \{[^}]*kbOpen\.current = false; userDragged\.current = false;/);
  assert.match(safe, /if \(cur && cur !== lastInput\) \{ lastInput = cur; lastLay = ''; userDragged\.current = false;/);
});

test('Scroll-Fix: alle Bildschirme mit Eingabefeldern laufen über SafeScroll (gemeinsame Stelle) – Spar-Tresor, Senden, Empfangen, Tausch, Wiederherstellen, Start/Entsperren', () => {
  for (const f of ['src/app/(tabs)/timelock.tsx', 'src/app/(tabs)/send.tsx', 'src/app/(tabs)/receive.tsx', 'src/features/swap/SwapScreen.tsx', 'src/app/restore.tsx', 'src/app/index.tsx']) {
    assert.match(fs.readFileSync(path.join(root, f), 'utf8'), /<Screen|<SafeScroll/, f);
  }
});
