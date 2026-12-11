import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as V from '../src/services/vault';
import { activeLockedSats, AppLock } from '../src/services/lockTypes';

const NOW = Date.UTC(2026, 10, 11, 12, 0, 0);
const mk = (o: Partial<AppLock> = {}): AppLock => ({ id: 'a', sats: 50_000, unlockUnix: Math.floor(NOW / 1000) + 10 * 86400, walletAddress: 'ADDR', createdAt: NOW, status: 'active', ...o });

test('Vault: Validierung – Betrag, Datum, Ziel', () => {
  const ok = V.validateVault({ name: ' Urlaub ', sats: 10_000, unlockUnix: V.unlockFromPreset(30, NOW), goalSats: 100_000 }, 50_000, NOW);
  assert.equal(ok.name, 'Urlaub');
  assert.equal(ok.goalSats, 100_000);
  assert.throws(() => V.validateVault({ name: 'x', sats: 10, unlockUnix: V.unlockFromPreset(30, NOW) }, 50_000, NOW), /VAULT_AMOUNT/);
  assert.throws(() => V.validateVault({ name: 'x', sats: 60_000, unlockUnix: V.unlockFromPreset(30, NOW) }, 50_000, NOW), /VAULT_TOO_MUCH/);
  assert.throws(() => V.validateVault({ name: 'x', sats: 10_000, unlockUnix: Math.floor(NOW / 1000) + 30 }, 50_000, NOW), /VAULT_DATE/);
  assert.throws(() => V.validateVault({ name: 'x', sats: 10_000, unlockUnix: Math.floor(NOW / 1000) + 40 * 365 * 86400 }, 50_000, NOW), /VAULT_DATE_FAR/);
  assert.throws(() => V.validateVault({ name: 'x', sats: 10_000, unlockUnix: V.unlockFromPreset(7, NOW), goalSats: 5_000 }, 50_000, NOW), /VAULT_GOAL/);
  assert.equal(V.validateVault({ name: '', sats: 10_000, unlockUnix: V.unlockFromPreset(7, NOW) }, 50_000, NOW).name, 'Tresor');
});

test('Vault: Datumseingabe', () => {
  assert.ok(V.parseDateInput('2027-01-31'));
  assert.equal(V.parseDateInput('2027-02-30'), null);
  assert.equal(V.parseDateInput('31.01.2027'), V.parseDateInput('2027-01-31'));
  assert.equal(V.parseDateInput('31.02.2027'), null);
  assert.equal(V.parseDateInput('1.1.2027'), V.parseDateInput('2027-01-01'));
  assert.equal(V.parseDateInput(''), null);
});

test('Vault: Countdown und Fortschritt', () => {
  const l = mk();
  const r = V.remaining(l.unlockUnix, NOW);
  assert.deepEqual([r.done, r.days, r.hours, r.minutes], [false, 10, 0, 0]);
  const r2 = V.remaining(Math.floor(NOW / 1000) + 3 * 3600 + 61, NOW);
  assert.deepEqual([r2.days, r2.hours, r2.minutes], [0, 3, 2]);
  assert.equal(V.remaining(Math.floor(NOW / 1000) - 5, NOW).done, true);
  assert.equal(V.timeProgress(NOW, l.unlockUnix, NOW + 5 * 86400_000), 0.5);
  assert.equal(V.timeProgress(NOW, l.unlockUnix, NOW + 99 * 86400_000), 1);
  assert.equal(V.goalProgress(25_000, 100_000), 0.25);
  assert.equal(V.goalProgress(500, undefined), null);
  assert.equal(V.goalProgress(200_000, 100_000), 1);
});

test('Vault: Sperre gegen spontanes Ausgeben – gesperrter Betrag ist nicht ausgebbar', () => {
  assert.equal(V.spendable(100_000, 50_000), 50_000);
  assert.equal(V.spendable(10_000, 50_000), 0);
  assert.equal(V.spendable(null, 5), null);
  const list = [mk(), mk({ id: 'b', sats: 7_000 }), mk({ id: 'c', status: 'released', sats: 1_000_000 }), mk({ id: 'd', walletAddress: 'OTHER', sats: 9 })];
  assert.equal(activeLockedSats(list, 'ADDR'), 57_000); // freigegebene + fremde Wallets zählen nicht
  assert.equal(V.exceedsBalance(57_000, 10_000), true);
  assert.equal(V.exceedsBalance(1, null), false);
});

test('Vault: Freigabe nur nach Ablauf – oder 24 h nach vorzeitiger Anfrage (Abkühlzeit)', () => {
  const l = mk();
  assert.equal(V.releaseState(l, NOW), 'locked');
  assert.throws(() => V.release(l, NOW), /VAULT_LOCKED/);
  const asked = V.requestEarly(l, NOW);
  assert.equal(V.releaseState(asked, NOW + 3600_000), 'cooling');
  assert.throws(() => V.release(asked, NOW + 23 * 3600_000), /VAULT_LOCKED/);
  assert.equal(V.releaseState(asked, NOW + 24 * 3600_000), 'ready');
  assert.equal(V.coolingLeftMs(asked, NOW + 20 * 3600_000), 4 * 3600_000);
  const rel = V.release(asked, NOW + 25 * 3600_000);
  assert.equal(rel.status, 'released');
  assert.throws(() => V.release(rel, NOW + 25 * 3600_000), /VAULT_CLOSED/);
  // Anfrage zurücknehmen
  assert.equal(V.releaseState(V.cancelEarly(asked), NOW + 3600_000), 'locked');
  // nach Ablauf ohne Anfrage
  assert.equal(V.releaseState(l, l.unlockUnix * 1000 + 1), 'ready');
  // zweite Anfrage startet die Uhr nicht neu
  assert.equal(V.requestEarly(asked, NOW + 5000).earlyRequestedAt, NOW);
});

test('Vault: Nachlegen nur mehr, nie weniger; nicht in geschlossenen Tresor', () => {
  assert.equal(V.topUp(mk(), 5_000, 20_000).sats, 55_000);
  assert.throws(() => V.topUp(mk(), 0, 20_000), /VAULT_AMOUNT/);
  assert.throws(() => V.topUp(mk(), -5, 20_000), /VAULT_AMOUNT/);
  assert.throws(() => V.topUp(mk(), 30_000, 20_000), /VAULT_TOO_MUCH/);
  assert.throws(() => V.topUp(mk({ status: 'released' }), 5, 20_000), /VAULT_CLOSED/);
});

test('Vault: ehrlicher Hinweis enthält die Kernaussagen (EN + DE)', () => {
  assert.match(V.HONEST_NOTE.EN, /only inside this app/);
  assert.match(V.HONEST_NOTE.EN, /not on the blockchain/);
  assert.match(V.HONEST_NOTE.EN, /seed words in another wallet/);
  assert.match(V.HONEST_NOTE.DE, /nur in dieser App/);
  assert.match(V.HONEST_NOTE.DE, /nicht auf der Blockchain/);
  assert.match(V.HONEST_NOTE.DE, /anderen Wallet/);
});
