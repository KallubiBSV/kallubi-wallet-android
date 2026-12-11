/**
 * UI-Fix Runde 2 (2.12.2026, Gerätefunde Tablet): scrypt nicht mehr synchron im JS-Faden, Auto-Sperre zählt überall,
 * PIN-Feld verliert keine Ziffern, Biometrie-Passwort eigenes Feld, Sicherung Zurück, Tresor Datum + Uhrzeit (1 Minute).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { decryptSeed, decryptSeedAsync, encryptSeed, encryptSeedAsync, KDF_ASYNC_TICK_MS } from '../src/services/crypto';
import { parseDateTimeInput, validateVault, VAULT_MIN_LEAD_MS } from '../src/services/vault';

const root = path.join(__dirname, '..');
const R = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
const SEED = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

test('Async-KDF: gleiches Format, gegenseitig lesbar, falsches Passwort erkannt, v3 lesbar', async () => {
  const a = await encryptSeedAsync(SEED, 'passwort-123456');
  assert.match(a, /^v4:15:8:1:[0-9a-f]{32}:[0-9a-f]{24}:[0-9a-f]+$/);
  assert.equal(decryptSeed(a, 'passwort-123456'), SEED);
  const b = encryptSeed(SEED, 'passwort-123456');
  assert.equal(await decryptSeedAsync(b, 'passwort-123456'), SEED);
  await assert.rejects(() => decryptSeedAsync(b, 'falsch-falsch-1'), /Falsches Passwort/);
  await assert.rejects(() => decryptSeedAsync('v4:20:8:1:aa:bb:cc', 'x'), /Ungültiges Wallet-Format/);
  const v3 = encryptSeed(SEED, '123456', 'pbkdf2');
  assert.equal(await decryptSeedAsync(v3, '123456'), SEED);
  assert.ok(KDF_ASYNC_TICK_MS > 0 && KDF_ASYNC_TICK_MS <= 50);
});

test('Async-KDF gibt den JS-Faden frei (Timer laufen während scrypt)', async () => {
  let ticks = 0;
  const iv = setInterval(() => { ticks++; }, 1);
  await encryptSeedAsync(SEED, 'passwort-123456');
  clearInterval(iv);
  assert.ok(ticks >= 1, 'kein einziger Timer lief während scrypt');
});

test('App-Abläufe nutzen nur noch die Async-KDF (kein synchrones scrypt beim Entsperren/PIN/Sicherung)', () => {
  const ctx = R('src/context/WalletContext.tsx');
  const pin = R('src/services/pinCore.ts');
  assert.doesNotMatch(ctx, /[^A-Za-z](encryptSeed|decryptSeed)\(/);
  assert.doesNotMatch(pin, /[^A-Za-z](encryptSeed|decryptSeed)\(/);
  assert.match(ctx, /decryptSeedAsync/);
  assert.match(pin, /decryptSeedAsync/);
});

test('Auto-Sperre: Berührung auf jedem Bildschirm + Tippen in Feldern zählt', () => {
  assert.match(R('src/app/_layout.tsx'), /onTouchStart=\{noteActivity\}/);
  assert.match(R('src/components/ui.tsx'), /noteActivity\(\); onChangeText\(v\)/);
  assert.match(R('src/context/WalletContext.tsx'), /setActivityHandler\(noteActivity\)/);
});

test('Sicherung: Ladekreis, kein Doppel-Tipp, Zurück immer möglich', () => {
  const b = R('src/app/backup.tsx');
  assert.match(b, /busy=\{busy\}/);
  assert.match(b, /canGoBack\(\) \? router\.back\(\) : router\.replace\('\/\(tabs\)\/overview'\)/);
});

test('Sicherheit-Karte: Biometrie-Passwort eigenes Feld, Busy, PinPad gesperrt während Prüfung', () => {
  const s = R('src/components/SettingsR4.tsx');
  assert.match(s, /value=\{bioPw\} onChangeText=\{setBioPw\}/);
  assert.match(s, /PinPad resetKey=\{pad\} onComplete=\{onPinDone\} disabled=\{busy\}/);
  const p = R('src/components/PinPad.tsx');
  assert.match(p, /cur\.current \+ d/);
  assert.match(p, /fired\.current = true/);
});

test('Tippschutz: verworfene Tipps zeigen einen Hinweis (Schutz selbst unverändert)', () => {
  const g = R('plugins/with-touch-guard.js');
  assert.match(g, /FLAG_WINDOW_IS_PARTIALLY_OBSCURED/);
  assert.match(g, /TouchGuard\.hintBlocked\(this, event\); return true/);
  assert.match(g, /Toast\.makeText/);
});

test('Tresor: eigenes Datum + Uhrzeit, frühestens 1 Minute', () => {
  const now = new Date(2026, 11, 2, 21, 0, 0).getTime();
  const u = parseDateTimeInput('02.12.2026', '21:02')!;
  assert.equal(new Date(u * 1000).getHours(), 21);
  assert.equal(new Date(u * 1000).getMinutes(), 2);
  assert.equal(parseDateTimeInput('02.12.2026', '')! , parseDateTimeInput('02.12.2026', '12:00'));
  assert.equal(parseDateTimeInput('02.12.2026', '24:00'), null);
  assert.equal(parseDateTimeInput('02.12.2026', '7'), null);
  assert.equal(parseDateTimeInput('31.02.2026', '10:00'), null);
  assert.equal(parseDateTimeInput('2026-12-02', '9.05')! - parseDateTimeInput('2026-12-02', '09:00')!, 300);
  assert.equal(VAULT_MIN_LEAD_MS, 60_000);
  assert.ok(validateVault({ name: 't', sats: 1000, unlockUnix: Math.floor(now / 1000) + 61 }, 5000, now));
  assert.throws(() => validateVault({ name: 't', sats: 1000, unlockUnix: Math.floor(now / 1000) + 59 }, 5000, now), /VAULT_DATE/);
  const tl = R('src/app/(tabs)/timelock.tsx');
  assert.match(tl, /testID="vault-time"/);
});

test('Quiz: Tastatur-Weiter springt ins nächste Wort, letztes Wort prüft', () => {
  const q = R('src/components/SeedBackup.tsx');
  assert.match(q, /quizRefs\.current\[idx \+ 1\]\?\.focus\(\)/);
  assert.match(q, /else submitQuiz\(\)/);
});

test('Startseite: PIN-Tastatur wird ins Bild gescrollt (Handy 360×800 dp, untere Reihe lag unter dem Rand)', () => {
  const s = R('src/app/index.tsx');
  assert.match(s, /homeScroll\.current\?\.scrollToEnd\(/);
  assert.match(s, /if \(!selected \|\| !hasPin \|\| usePw\) return;/);
  assert.match(s, /testID="home" scrollRef=\{homeScroll\}/);
  assert.match(R('src/components/safe.tsx'), /const sref = scrollRef \?\? ownScroll[\s\S]*ref=\{sref\}/);
});
