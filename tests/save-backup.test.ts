/** r4: Wallet-Datei direkt in Ordner speichern (SAF) – Inhalt, Abbruch, Fehler, Rückweg über den Import. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backupBody, backupFileName, nameFromUri, saveBackupToFolder, saveErrorText, SafLike } from '../src/services/saveBackup';
import { parseImportFile } from '../src/services/importFile';
import { encryptSeed } from '../src/services/crypto';
import { deriveAddress } from '../src/services/wallet';
import { checkImportFile } from '../src/services/importCheck';

const ABANDON = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

const fakeSaf = (over: Partial<SafLike> = {}) => {
  const calls: any = { created: [], written: [] };
  const saf: SafLike = {
    requestDirectoryPermissionsAsync: async () => ({ granted: true, directoryUri: 'content://com.android.externalstorage.documents/tree/primary%3ADownload' }),
    createFileAsync: async (dir, name, mime) => { calls.created.push([dir, name, mime]); return dir + '/document/primary%3ADownload%2F' + encodeURIComponent(name); },
    writeAsStringAsync: async (uri, body, o) => { calls.written.push([uri, body, o]); },
    ...over,
  };
  return { saf, calls };
};

test('Dateiname: kein Wallet-Name/Adresse, .json, lokale Zeit', () => {
  assert.equal(backupFileName(new Date(2026, 10, 11, 23, 5)), 'kallubi-wallet-2026-11-11-2305.json');
});

test('Inhalt: genau wie beim Teilen (aktive Wallet, sonst Liste), 2 Leerzeichen, verschlüsselt', () => {
  const list = [{ id: 'a', encryptedMnemonic: 'v3:xx' }, { id: 'b', encryptedMnemonic: 'v3:yy' }];
  assert.equal(backupBody(list, 'b'), JSON.stringify([list[1]], null, 2));
  assert.equal(backupBody(list, 'zzz'), JSON.stringify(list, null, 2));
});

test('Speichern: Ordner gewählt → createFile(application/json) + write mit exakt dem Inhalt', async () => {
  const { saf, calls } = fakeSaf();
  const body = '[{"id":"a"}]';
  const r = await saveBackupToFolder(saf, body, 'kallubi-wallet-2026-11-11-2305.json', 'utf8');
  assert.equal(r.status, 'saved');
  assert.equal(calls.created.length, 1);
  assert.equal(calls.created[0][1], 'kallubi-wallet-2026-11-11-2305.json');
  assert.equal(calls.created[0][2], 'application/json');
  assert.equal(calls.written.length, 1);
  assert.equal(calls.written[0][1], body);
  if (r.status === 'saved') assert.equal(r.name, 'kallubi-wallet-2026-11-11-2305.json');
});

test('Speichern: Abbruch im Ordner-Dialog → nichts angelegt, nichts geschrieben', async () => {
  const { saf, calls } = fakeSaf({ requestDirectoryPermissionsAsync: async () => ({ granted: false }) });
  const r = await saveBackupToFolder(saf, 'x', 'a.json');
  assert.equal(r.status, 'cancelled');
  assert.equal(calls.created.length + calls.written.length, 0);
});

test('Speichern: Fehler werden weitergegeben und als verständlicher Text angezeigt (DE/EN)', async () => {
  const { saf } = fakeSaf({ createFileAsync: async () => { throw new Error('java.lang.SecurityException: Permission Denial at /secret/path'); } });
  await assert.rejects(() => saveBackupToFolder(saf, 'x', 'a.json'), /SecurityException/);
  const de = saveErrorText(true, new Error('java.lang.SecurityException: Permission Denial'));
  const en = saveErrorText(false, new Error('weird io error at /data/x'));
  assert.match(de, /Berechtigung/); assert.doesNotMatch(de, /java|SecurityException/);
  assert.match(en, /Could not save/); assert.doesNotMatch(en, /\/data/);
});

test('Dateiname aus Uri (auch „ (1)“) und Fallback', () => {
  assert.equal(nameFromUri('content://x/tree/primary%3ADownload/document/primary%3ADownload%2Fkallubi-wallet-1%20(1).json', 'f.json'), 'kallubi-wallet-1 (1).json');
  assert.equal(nameFromUri('content://x/document/123', 'f.json'), 'f.json');
});

test('Rückweg: gespeicherte Datei besteht die Import-Prüfung und lässt sich wiederherstellen', async () => {
  const pw = 'test-passwort-123';
  const PATH = "m/44'/236'/0'/0/0";
  const wallet = { id: 'w1', name: 'Test', address: deriveAddress(ABANDON, PATH), path: PATH, encryptedMnemonic: encryptSeed(ABANDON, pw), createdAt: 1 };
  const body = backupBody([wallet], 'w1');
  assert.ok(!body.includes('abandon'), 'kein Klartext-Seed in der Datei');
  const { saf, calls } = fakeSaf();
  const r = await saveBackupToFolder(saf, body, backupFileName(new Date(2026, 10, 11, 23, 5)));
  assert.equal(r.status, 'saved');
  const written = calls.written[0][1];
  assert.ok(!written.includes('abandon'));
  checkImportFile(r.status === 'saved' ? r.name : '', 'application/octet-stream', written.length, written, true);
  const res = parseImportFile(written, pw, []);
  assert.equal(res.wallets.length, 1);
  assert.equal(res.wallets[0].address, wallet.address);
  assert.throws(() => parseImportFile(written, 'falsch', []));
});
