import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P2PKH, Transaction, UnlockingScript } from '@bsv/sdk';
import { checkActualFee, checkAffordable, computeTotals, recipientsFromParams, verifySourceUtxo } from '../src/services/send';
import { deriveAddress } from '../src/services/wallet';

const ABANDON = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const OURS = deriveAddress(ABANDON, "m/44'/0'/0'/0/0");
const OTHER = deriveAddress(ABANDON, "m/44'/0'/0'/0/1");

test('Fix 2: Summe aller Empfänger + Gebühr', () => {
  const t = computeTotals([{ address: OTHER, sats: 1000 }, { address: OTHER, sats: 2500 }, { address: OTHER, sats: 600 }], 120);
  assert.deepEqual(t, { outputsSats: 4100, feeSats: 120, totalSats: 4220 });
});

test('Fix 2: Guthaben-Prüfung nutzt die Gesamtsumme', () => {
  assert.doesNotThrow(() => checkAffordable(4220, 0, 4220));
  assert.throws(() => checkAffordable(4219, 0, 4220));
  // gesperrte Coins werden abgezogen
  assert.throws(() => checkAffordable(10000, 6000, 4220));
});

test('Fix 2: mehrere Empfänger aus den Formular-Feldern', () => {
  const r = recipientsFromParams({ toAddress: OTHER, amountBsv: 0.00001, extra: [{ address: OURS, amountBsv: 0.00002 }, { address: '', amountBsv: 0 }] } as any);
  assert.equal(r.length, 2);
  assert.equal(r[0].sats + r[1].sats, 3000);
});

test('Fix 3: Gebühr-Obergrenze 10.000 sats', () => {
  assert.throws(() => computeTotals([{ address: OTHER, sats: 1000 }], 10001));
  assert.equal(checkActualFee(20000, 19900), 100);
  assert.throws(() => checkActualFee(20000, 5000));
  assert.throws(() => checkActualFee(1000, 2000));
});

function sourceTx(to: string, sats: number) {
  const tx = new Transaction();
  tx.addInput({ sourceTXID: '11'.repeat(32), sourceOutputIndex: 0, unlockingScript: new UnlockingScript(), sequence: 0xffffffff });
  tx.addOutput({ lockingScript: new P2PKH().lock(to), satoshis: sats });
  return tx;
}

test('Fix 3: echte Quell-TX wird akzeptiert', () => {
  const tx = sourceTx(OURS, 5000);
  const r = verifySourceUtxo(tx.toHex(), { tx_hash: tx.id('hex') as string, tx_pos: 0, value: 5000 }, OURS);
  assert.equal(r.satoshis, 5000);
});

test('Fix 3: manipulierte Server-Daten werden abgelehnt', () => {
  const tx = sourceTx(OURS, 5000);
  const id = tx.id('hex') as string;
  // falsche txid (Server liefert andere TX)
  assert.throws(() => verifySourceUtxo(tx.toHex(), { tx_hash: '22'.repeat(32), tx_pos: 0, value: 5000 }, OURS), /txid/);
  // Server behauptet höheren Betrag
  assert.throws(() => verifySourceUtxo(tx.toHex(), { tx_hash: id, tx_pos: 0, value: 900000 }, OURS), /Betrag/);
  // Ausgang existiert nicht
  assert.throws(() => verifySourceUtxo(tx.toHex(), { tx_hash: id, tx_pos: 3, value: 5000 }, OURS), /existiert/);
  // Ausgang gehört jemand anderem
  const foreign = sourceTx(OTHER, 5000);
  assert.throws(() => verifySourceUtxo(foreign.toHex(), { tx_hash: foreign.id('hex') as string, tx_pos: 0, value: 5000 }, OURS), /gehört nicht/);
  // Müll
  assert.throws(() => verifySourceUtxo('zz', { tx_hash: id, tx_pos: 0, value: 5000 }, OURS));
});
