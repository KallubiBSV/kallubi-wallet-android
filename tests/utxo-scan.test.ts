import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseUnspentResponse } from '../src/services/chain';
import { applyPendingToUtxos, clearPending, recordPendingTx } from '../src/services/pending';
import { accountBaseFromPath, chooseDerivation, scanChain } from '../src/services/scan';

const T1 = 'aa'.repeat(32), T2 = 'bb'.repeat(32), T3 = 'cc'.repeat(32);

test('Fix 7: UTXO-Antwort als Liste oder {result}', () => {
  const u = { tx_hash: T1, tx_pos: 0, value: 1000, height: 5 };
  assert.equal(parseUnspentResponse([u]).utxos.length, 1);
  const r = parseUnspentResponse({ result: [u, { ...u, tx_pos: 1, isSpentInMempoolTx: true }], nextPageToken: 'abc' });
  assert.equal(r.utxos.length, 2);
  assert.equal(r.utxos[1].isSpentInMempoolTx, true);
  assert.equal(r.next, 'abc');
  assert.equal(parseUnspentResponse({ result: [] }).utxos.length, 0);
});

test('Fix 7: Fehler / kaputte Antworten werfen (kein stilles 0-Saldo)', () => {
  assert.throws(() => parseUnspentResponse({ error: 'rate limit' }));
  assert.throws(() => parseUnspentResponse(null));
  assert.throws(() => parseUnspentResponse('Too many requests'));
  assert.throws(() => parseUnspentResponse([{ tx_hash: 'x', tx_pos: 0, value: 1 }]));
  assert.throws(() => parseUnspentResponse([{ tx_hash: T1, tx_pos: 0, value: -5 }]));
});

test('Fix 7: lokal ausgegebene UTXOs weg, Wechselgeld sofort da', () => {
  clearPending();
  const addr = '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA';
  const server = [
    { tx_hash: T1, tx_pos: 0, value: 5000 },
    { tx_hash: T2, tx_pos: 0, value: 3000, isSpentInMempoolTx: true },
  ];
  // ohne Pending: mempool-ausgegebene wird entfernt
  assert.deepEqual(applyPendingToUtxos(addr, server).map((u) => u.tx_hash), [T1]);
  recordPendingTx({ txid: T3, rawHex: '00', address: addr, spent: [`${T1}:0`], change: { tx_pos: 1, value: 3900 }, createdAt: 1000 });
  const after = applyPendingToUtxos(addr, server, 2000);
  assert.deepEqual(after.map((u) => `${u.tx_hash}:${u.value}`), [`${T3}:3900`]);
  // Server hat aufgeholt: Wechselgeld nicht doppelt
  const caught = applyPendingToUtxos(addr, [{ tx_hash: T3, tx_pos: 1, value: 3900 }], 3000);
  assert.equal(caught.length, 1);
  clearPending();
});

test('Gap-Limit: Scan stoppt nach N unbenutzten in Folge', async () => {
  const used = new Set([0, 3, 25]); // Index 25 liegt hinter einer Lücke von 21
  const derive = (p: string) => `addr${p.split('/').pop()}`;
  const isUsed = async (as: string[]) => new Map(as.filter((a) => used.has(Number(a.slice(4)))).map((a) => [a, 1] as [string, number]));
  const hits20 = await scanChain(derive, "m/44'/0'/0'", 0, 20, isUsed);
  assert.deepEqual(hits20.map((h) => h.index), [0, 3]);
  const hits100 = await scanChain(derive, "m/44'/0'/0'", 0, 100, isUsed);
  assert.deepEqual(hits100.map((h) => h.index), [0, 3, 25]);
  assert.equal(hits100[2].path, "m/44'/0'/0'/0/25");
});

test('Import: BIP44/Kallubi-Entscheidung', () => {
  assert.equal(chooseDerivation(true, true), 'both');
  assert.equal(chooseDerivation(false, true), 'kallubi');
  assert.equal(chooseDerivation(true, false), 'bip44');
  assert.equal(chooseDerivation(false, false), 'none');
  assert.equal(accountBaseFromPath("m/44'/0'/0'/0/7"), "m/44'/0'/0'");
  assert.equal(accountBaseFromPath('kallubi'), null);
});
