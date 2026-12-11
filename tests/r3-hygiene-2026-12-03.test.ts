/** R3 (Zweit-Prüfer A1): keine Bau-Dateien im Git (interne Pfade). Läuft auch vor dem GitHub-Push. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
test('Hygiene: keine Bau-Ordner (*/build/, */build/intermediates/*, .gradle, .cxx) im Git', () => {
  let files: string[] = [];
  try { files = execFileSync('git', ['ls-files'], { cwd: path.join(__dirname, '..'), encoding: 'utf8' }).split('\n').filter(Boolean); } catch { return; } // ohne Git (Quell-Archiv): nichts zu prüfen
  const bad = files.filter((f) => /(^|\/)(build\/intermediates\/|build\/|\.gradle\/|\.cxx\/)/.test(f));
  assert.deepEqual(bad, []);
});
