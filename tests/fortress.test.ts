/** r4-Festung: volle Adressen, Sende-Warnungen, Sperren-Aufräumen, Netz-Banner, Über-Seite. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { groupAddress, listAddress } from '../src/services/addressFormat';
import { sendWarnings, LARGE_SEND_SATS } from '../src/services/sendWarn';
const root = __dirname + '/..';
const read = (f: string) => fs.readFileSync(root + '/' + f, 'utf8');

test('groupAddress: keine Zeichen gehen verloren, Gruppen zu 4', () => {
  const a = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT';
  const g = groupAddress(a);
  assert.equal(g.replace(/ /g, ''), a);
  assert.ok(g.split(' ').every((x) => x.length <= 4));
  assert.equal(groupAddress(''), '');
});
test('listAddress kürzt nur lange Adressen', () => {
  assert.equal(listAddress('short'), 'short');
  assert.match(listAddress('1BoatSLRHtKNngkdXEeobR76b53LETtpyT'), /^1BoatS….{0}.*LETtpyT$|…/);
});
test('Sende-Warnung: alles senden, großer Betrag, normal', () => {
  assert.deepEqual(sendWarnings(10_000, 10_000), { isMax: true, isLarge: false });
  assert.deepEqual(sendWarnings(9_999, 10_000), { isMax: true, isLarge: false }); // Rundung 1 sat
  assert.deepEqual(sendWarnings(LARGE_SEND_SATS, null), { isMax: false, isLarge: true });
  assert.deepEqual(sendWarnings(95, 100), { isMax: false, isLarge: true }); // ≥ 90 %
  assert.deepEqual(sendWarnings(1_000, 1_000_000), { isMax: false, isLarge: false });
  assert.deepEqual(sendWarnings(5, 0), { isMax: false, isLarge: false }); // Guthaben 0: kein falscher Alarm
});
test('Bestätigung: MAINNET-Badge, Warnung, volle Adresse (kein shortAddr/slice im Dialog)', () => {
  const s = read('src/app/(tabs)/send.tsx');
  assert.match(s, /MAINNET – ECHTES GELD/); assert.match(s, /confirm-warn-max/); assert.match(s, /confirm-warn-large/);
  assert.match(s, /groupAddress\(r\.address\)/);
  assert.doesNotMatch(s, /<Text selectable style=\{styles\.sumAddr\}>\{r\.address\.slice/);
});
test('Swap-Status zeigt die volle Auszahlungsadresse', () => {
  const s = read('src/features/swap/SwapScreen.tsx');
  assert.match(s, /groupAddress\(active\.payout\)/);
  assert.doesNotMatch(s, /active\.payout\.slice/);
});
test('Sperren räumt auf: Sitzungsfelder, Entwurf, Zwischenablage', () => {
  const w = read('src/context/WalletContext.tsx');
  const lock = w.slice(w.indexOf('const lock = useCallback'), w.indexOf('const lock = useCallback') + 800);
  for (const x of ["mnemonic = ''", "passphrase = ''", 'setLastCreatedWords(null)', 'setDraftRecipient(null)', 'flushClipboard']) assert.ok(lock.includes(x), x);
});
test('Offline-Banner im Tab-Layout, Leer-Zustände mit nächstem Schritt', () => {
  assert.match(read('src/app/(tabs)/_layout.tsx'), /testID="net-offline"/);
  assert.match(read('src/app/(tabs)/history.tsx'), /hist-empty-receive/);
  assert.match(read('src/app/(tabs)/overview.tsx'), /Noch kein Guthaben/);
});
test('Über-Seite: Zertifikats-Fingerabdruck + Prüfanleitung', () => {
  const l = read('src/config/legal.ts');
  assert.match(l, /RELEASE_CERT_SHA256 = '[0-9a-f]{64}'/);
  assert.match(read('src/components/SettingsR4.tsx'), /about-verify/);
});

import { bsvToSats, checkMinFee } from '../src/services/send';
test('bsvToSats: streng – Komma ok, Hex/Exponent/Text/zu viele Stellen ungültig', () => {
  assert.equal(bsvToSats('0,5'), 50_000_000);
  assert.equal(bsvToSats('1'), 100_000_000);
  assert.equal(bsvToSats('0.00000001'), 1);
  assert.equal(bsvToSats(' 2.5 '), 250_000_000);
  for (const bad of ['0x10', '1e3', '5 BSV', '-1', '', '.', '1.123456789', '1,2,3', 'Infinity', 'NaN']) assert.ok(Number.isNaN(bsvToSats(bad)), bad);
  assert.ok(Number.isNaN(bsvToSats(NaN)));
});
test('Mindestgebühr gegen echte Größe: zu niedrig wird vor dem Senden abgelehnt', () => {
  checkMinFee(2 * 374, 50); // 374 Byte, 50 sats ok
  assert.throws(() => checkMinFee(2 * 10_000, 100), /zu niedrig/); // 10 kB braucht ≈ 1000 sats
  checkMinFee(2 * 10_000, 950); // Toleranz
});

import { errText } from '../src/i18n/errors';
test('Neue Fehlertexte sind EN-übersetzt', () => {
  assert.match(errText('EN', new Error('Gebühr 5 sats zu niedrig für 1000 Byte (min. 95) – Senden abgebrochen')), /too low/);
  assert.match(errText('EN', new Error('Betrag + Gebühr höher als das Guthaben')), /exceed/);
});

test('Speicher: beschädigter Bestand wird vor dem Überschreiben gesichert; Schreibzugriffe laufen nacheinander', () => {
  const s = read('src/services/storage.ts');
  assert.match(s, /_corrupt_backup/); assert.match(s, /function serial/);
  assert.match(s, /upsertWallet\(w: StoredWallet\): Promise<void> \{\s*return serial/);
});
test('Netz: Lesen der Antwort hat Zeitlimit; unvollständige UTXO-Seiten → Fehler statt falscher Saldo', () => {
  const c = read('src/services/chain.ts');
  assert.match(c, /withReadTimeout\(readJsonCapped\(res\)\)/); assert.match(c, /if \(token\) throw new Error\('Saldo unbekannt/); // RC2 (M5): jetzt mit Größen-Grenze
});
test('Neuer Seed im Speicher: nach langer Hintergrundzeit verworfen', () => {
  assert.match(read('src/app/index.tsx'), /120_000\) \{ setPendingNew\(null\)/);
});
