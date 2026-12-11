/** r4-UX: Navigation – jede Seite genau ein Zugang, höchstens 5 Tabs, Zurück-Wege, Einstellungs-Gruppen vollständig. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const root = __dirname + '/..';
const read = (f: string) => fs.readFileSync(root + '/' + f, 'utf8');
const layout = read('src/app/(tabs)/_layout.tsx');
const more = read('src/app/(tabs)/more.tsx');
const overview = read('src/app/(tabs)/overview.tsx');
const settings = read('src/components/SettingsR4.tsx');

test('Tabs: höchstens 5, nur Hauptbereiche, Mehr immer dabei', () => {
  const ids = [...layout.matchAll(/\{ href: '\/\(tabs\)\/(\w+)', id: '(\w+)'/g)].map((m) => m[2]);
  assert.deepEqual(ids, ['overview', 'history', 'swap', 'more']);
  assert.ok(ids.length <= 5);
  assert.match(layout, /ALL_TABS\.filter\(\(x\) => x\.id !== 'swap' \|\| swapEnabled\(\)\)/);
});

test('Kein doppelter Zugang: Hub-Ziele sind eindeutig und kein Tab-Ziel', () => {
  const tabHrefs = [...layout.matchAll(/\{ href: '(\/\(tabs\)\/\w+)', id:/g)].map((m) => m[1]);
  const hubHrefs = [...more.matchAll(/href: '([^']+)'/g)].map((m) => m[1]);
  assert.equal(new Set(hubHrefs).size, hubHrefs.length, 'Hub: doppelte Ziele');
  for (const h of hubHrefs) assert.ok(!tabHrefs.includes(h), h + ' steht schon in der unteren Leiste');
  // Senden/Empfangen: nur Übersicht-Knöpfe; Verlauf/Kaufen nicht noch einmal dort
  assert.match(overview, /id: 'send'/); assert.match(overview, /id: 'receive'/);
  assert.doesNotMatch(overview, /id: 'history'/);
});

test('Jede Seite ist erreichbar: Hub deckt Adressbuch, Tresor, Einstellungen, Hilfe, Recht, Über ab', () => {
  for (const h of ['/(tabs)/contacts', '/(tabs)/timelock', '/(tabs)/more?s=security', '/(tabs)/more?s=backup', '/(tabs)/more?s=display', '/(tabs)/more?s=advanced', '/(tabs)/more?s=about', '/support', '/legal'])
    assert.ok(more.includes(`'${h}'`), h);
  const sections = /const SECTIONS = \[([^\]]+)\]/.exec(more)![1].replace(/['\s]/g, '').split(',');
  assert.deepEqual(sections, ['security', 'backup', 'display', 'advanced', 'about']);
  for (const sct of sections) assert.ok(more.includes(`section === '${sct}'`) || settings.includes(`section === '${sct}'`), 'Abschnitt ohne Inhalt: ' + sct);
});

test('Sicherheits-Funktionen bleiben vorhanden (PIN, Biometrie, Auto-Sperre, Passwort, Seed, Datei, Update)', () => {
  assert.match(settings, /settings-lock/); assert.match(settings, /set-pin/); assert.match(settings, /set-bio/);
  assert.match(more, /settings-security/); assert.match(more, /revealSeed/); assert.match(more, /changePassword/);
  assert.match(more, /file-save-folder/);
  assert.match(settings, /UpdateCard/);
  assert.match(layout, /UpdateBanner/);
});

test('Zurück: Pfeil auf Unterseiten, Android-Zurück läuft dieselbe Stufe, Übersicht beendet die App', () => {
  assert.match(layout, /testID="hdr-back"/);
  assert.match(layout, /BackHandler\.addEventListener\('hardwareBackPress', back\)/);
  assert.match(layout, /return false; \/\/ Übersicht/);
  // reine Funktion testen
  const m = /export function backTarget[\s\S]*?\n}\n/.exec(layout)![0];
  assert.match(m, /contacts[\s\S]*\/\(tabs\)\/more/); assert.match(m, /send[\s\S]*\/\(tabs\)\/overview/);
});

test('Header: keine Sprach-Umschaltung mehr doppelt (Sprache nur unter Anzeige), Sperren-Knopf bleibt', () => {
  assert.doesNotMatch(layout, /lang-toggle/);
  assert.match(layout, /testID="lock-btn"/);
  assert.match(more, /set-lang-de/);
});

test('Release: Update-Berechtigung nur REQUEST_INSTALL_PACKAGES, Update-Host erlaubt', () => {
  const app = JSON.parse(read('app.json')).expo.android;
  assert.deepEqual(app.permissions, ['android.permission.REQUEST_INSTALL_PACKAGES']);
  assert.match(read('security/allowed-domains.txt'), /^updates\.kallubi-bsv-explorer\.de /m);
});

test('Gleiche Wortliste DE/EN (Desktop-Gleichstand): Tabs, Spar-Tresor, Support-Zeit 24 h', () => {
  assert.match(layout, /de: 'Übersicht', en: 'Overview'/);
  assert.match(layout, /de: 'Verlauf', en: 'History'/);
  assert.match(layout, /de: 'Kaufen', en: 'Buy'/);
  assert.match(layout, /de: 'Mehr', en: 'More'/);
  assert.match(more, /Spar-Tresor/); assert.match(more, /Savings vault/);
  assert.doesNotMatch(more + layout, /24–48/);
  assert.match(read('src/config/legal.ts'), /SUPPORT_REPLY_HOURS = 24/);
  const i18n = read('src/i18n/index.ts');
  assert.doesNotMatch(i18n, /: '[^']*imelock/);
});

test('Funktionen für Desktop-Gleichstand: mehrere Empfänger (Erweitert), 24 Wörter, QR als Bild', () => {
  const send = read('src/app/(tabs)/send.tsx');
  assert.match(send, /Empfänger \$\{i \+ 2\}/); assert.match(send, /advanced \? extras/);
  assert.match(read('src/app/index.tsx'), /setSeedLen\(24\)/);
  const rc = read('src/app/(tabs)/receive.tsx');
  assert.match(rc, /rc-qr-save/); assert.match(rc, /rc-qr-share/); assert.match(rc, /image\/png/);
});

test('Datumsfelder im Verlauf laufen auf schmalen Schirmen nicht aus der Karte', () => {
  const hist = read('src/app/(tabs)/history.tsx');
  assert.match(hist, /style=\{styles\.dateRow\}/);
  assert.match(hist, /dateRow:\s*\{[^}]*flexDirection:\s*'row'[^}]*gap:\s*8/);
  assert.match(hist, /date:\s*\{[^}]*minWidth:\s*0/);
});
