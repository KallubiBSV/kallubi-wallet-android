/**
 * Runde 7 (Android): Obergrenze 21 Mio. BSV für jeden Betrag und die Summe, Staub-Grenze bei Empfängern (Gleichstand mit Desktop).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bsvToSats, validateRecipients, MAX_MONEY_SATS } from '../src/services/send';
import { amountParamToSats, parsePaymentUri } from '../src/services/bip21';
import { trMsg } from '../src/i18n/errors';

const A = '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA';
const B = '1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2';

test('R7-A1: bsvToSats – alles über 21 Mio. BSV ist ungültig (NaN), die Grenze selbst gilt', () => {
  assert.equal(MAX_MONEY_SATS, 21_000_000 * 1e8);
  assert.equal(bsvToSats('21000000'), MAX_MONEY_SATS);
  assert.ok(Number.isNaN(bsvToSats('21000000.00000001')));
  assert.ok(Number.isNaN(bsvToSats(1e30)));
  assert.ok(Number.isNaN(bsvToSats('99999999999999999999')));
  assert.equal(bsvToSats('0,00000546'), 546);
  assert.equal(bsvToSats('0,5'), 50_000_000);
  assert.equal(bsvToSats('0.5'), 50_000_000);
});

test('R7-A1: BIP21-Betrag – höchstens 21 Mio. BSV (Gleichstand mit Desktop)', () => {
  assert.equal(amountParamToSats('21000000'), MAX_MONEY_SATS);
  assert.throws(() => amountParamToSats('21000000.00000001'), /Ungültiger Betrag/);
  assert.throws(() => amountParamToSats('999999999'), /Ungültiger Betrag/);
  assert.throws(() => parsePaymentUri(`bitcoin:${A}?amount=100000000`), /Ungültiger Betrag/);
  assert.equal(parsePaymentUri(`bitcoin:${A}?amount=0.01`).amountSats, 1_000_000);
});

test('R7-A2: validateRecipients – Staub-Grenze, Obergrenze je Betrag und für die Summe', () => {
  assert.equal(validateRecipients([{ address: A, sats: 55 }]).length, 1);
  assert.equal(validateRecipients([{ address: A, sats: 300 }]).length, 1);
  assert.equal(validateRecipients([{ address: A, sats: 500 }]).length, 1);
  assert.equal(validateRecipients([{ address: A, sats: 546 }]).length, 1);
  assert.throws(() => validateRecipients([{ address: A, sats: 54 }]), /zu klein/);
  assert.throws(() => validateRecipients([{ address: A, sats: 1 }]), /zu klein/);
  assert.throws(() => validateRecipients([{ address: A, sats: MAX_MONEY_SATS + 1 }]), /Ungültiger Betrag/);
  assert.throws(() => validateRecipients([{ address: A, sats: 1e38 }]), /Ungültiger Betrag/);
  assert.throws(() => validateRecipients([{ address: A, sats: 1.5e15 }, { address: B, sats: 1.5e15 }]), /Gesamtbetrag/);
  assert.equal(validateRecipients([{ address: A, sats: 1000 }, { address: B, sats: 2000 }]).length, 2);
});

test('R8-A: the new R7 messages are translated for English users (no German text slips through)', () => {
  assert.equal(trMsg('EN', 'Betrag zu klein (unter 55 sats): 1LqBGSKuX5…'), 'Amount too small (below 55 sats): 1LqBGSKuX5…');
  assert.equal(trMsg('EN', 'Gesamtbetrag ungültig'), 'The total amount is invalid');
  assert.equal(trMsg('EN', 'Max. 20 Empfänger'), 'At most 20 recipients');
  assert.equal(trMsg('EN', 'Ungültiger Betrag für 1LqBGSKuX5…'), 'Invalid amount for 1LqBGSKuX5…');
  assert.equal(trMsg('EN', 'Ungültiger Betrag in Quell-Transaktion'), 'Invalid amount in the source transaction');
  assert.equal(trMsg('DE', 'Gesamtbetrag ungültig'), 'Der Gesamtbetrag ist ungültig');
  // the real messages thrown by validateRecipients map to English
  for (const bad of [[{ address: A, sats: 54 }], [{ address: A, sats: 1.5e15 }, { address: B, sats: 1.5e15 }]]) {
    try { validateRecipients(bad); assert.fail('should throw'); } catch (e) { assert.ok(!/Betrag|ungültig/.test(trMsg('EN', (e as Error).message)), (e as Error).message); }
  }
});
