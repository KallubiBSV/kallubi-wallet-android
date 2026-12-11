/** r2: Datei-Import – Typ, Größe und Inhalt werden vor dem Entschlüsseln geprüft. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkImportFile, IMPORT_MAX_BYTES } from '../src/services/importCheck';

test('Import-Datei: gültige Fälle', () => {
  checkImportFile('kallubi-backup.json', 'application/json', 2000, '{"v":3}', true);
  checkImportFile('backup.json', 'application/octet-stream', 2000, '[{}]', true); // Android meldet .json oft so
  checkImportFile('backup.kallubi', undefined, undefined, '{"a":1}', false);
});

test('Import-Datei: abgelehnt', () => {
  assert.throws(() => checkImportFile('foto.jpg', 'image/jpeg', 2000, null, true), /\.json/);
  assert.throws(() => checkImportFile('x.json', 'image/png', 10, null, true), /Dateityp/);
  assert.throws(() => checkImportFile('big.json', 'application/json', IMPORT_MAX_BYTES + 1, null, true), /zu groß/);
  assert.throws(() => checkImportFile('big.json', undefined, undefined, '{' + 'a'.repeat(IMPORT_MAX_BYTES), false), /too large/);
  assert.throws(() => checkImportFile('e.json', undefined, undefined, '   ', true), /leer/);
  assert.throws(() => checkImportFile('e.json', undefined, undefined, 'hallo', true), /JSON/);
});
