/** r2: Auto-Gebühr – gleiche Regeln wie Desktop r4 (wallet-fee.cjs). Ohne Netzwerk. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateSize, feeForSize, maxSendable, normalizeRate, parseCustomRate, planCoins } from '../src/services/fee';
import { computeTotals, estimateFeeSats, selectUtxos } from '../src/services/send';
import { FEE_RATE_DEFAULT, FEE_RATES } from '../src/config/wallet';
import { desktopFile } from './_desktop';

test('Fee: Standard = Auto 110 sat/kB, Stufen wie Desktop', () => {
  assert.equal(FEE_RATE_DEFAULT, 110);
  assert.deepEqual({ ...FEE_RATES }, { auto: 110, low: 100, normal: 110, high: 500 });
  assert.equal(normalizeRate(undefined), 110);
  assert.equal(normalizeRate('high'), 500);
  assert.throws(() => normalizeRate(99));
  assert.throws(() => normalizeRate(5001));
  assert.equal(parseCustomRate(' 250 '), 250);
  assert.throws(() => parseCustomRate('1.5'));
  assert.throws(() => parseCustomRate('abc'));
});

test('Fee: Größe und Mindestgebühr', () => {
  assert.equal(estimateSize(1, 2), 10 + 148 + 68);
  assert.equal(feeForSize(226, 110), 50); // 24.86 → Mindestgebühr 50
  assert.equal(feeForSize(10 + 148 * 10 + 68, 500), 779);
  assert.throws(() => feeForSize(10 + 148 * 200 + 68, 5000)); // über 10 000 sats Obergrenze
});

test('Fee: planCoins – mit / ohne Wechselgeld, zu wenig Guthaben', () => {
  const p = planCoins([100_000], 50_000, 1, 'auto');
  assert.deepEqual(p, { count: 1, sum: 100_000, fee: 50, change: 49_950 });
  const q = planCoins([50_090], 50_000, 1, 'auto'); // Rest 40 < Staub 55 → geht an Gebühr
  assert.equal(q.change, 0);
  assert.equal(q.fee, 90);
  const keep = planCoins([50_300], 50_000, 1, 'auto'); // Rest 250 >= 55 → Wechselgeld
  assert.equal(keep.change, 250);
  assert.equal(keep.fee, 50);
  const e = (() => { try { planCoins([1000], 5000, 1); } catch (x) { return x as any; } })();
  assert.equal(e?.code, 'INSUFFICIENT');
  assert.equal(maxSendable([60_000, 40_000], 0, 1, 'auto'), 100_000 - 50);
  assert.equal(maxSendable([], 0, 1), 0);
});

test('Fee: sendBsv wählt mit Betrag+Gebühr dieselben Coins wie planCoins', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  for (let i = 0; i < 300; i++) {
    const values = Array.from({ length: 1 + Math.floor(rnd() * 8) }, () => 546 + Math.floor(rnd() * 200_000));
    const total = values.reduce((s, v) => s + v, 0);
    const amount = 546 + Math.floor(rnd() * total);
    const rate = (['auto', 'low', 'normal', 'high'] as const)[i % 4];
    let plan;
    try { plan = planCoins(values, amount, 1, rate); } catch { continue; }
    const { totalSats } = computeTotals([{ address: '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA', sats: amount }], plan.fee);
    const utxos = values.map((value, n) => ({ tx_hash: String(n).padStart(64, '0'), tx_pos: 0, value, height: 1 }));
    const sel = selectUtxos(utxos as any, totalSats);
    assert.equal(sel.selected.length, plan.count, `Fall ${i}`);
    assert.equal(sel.total, plan.sum);
  }
});

const DESK = desktopFile('wallet-fee.cjs');
test('Fee: identisch mit Desktop r4 (wallet-fee.cjs)', { skip: !DESK && 'Desktop-Code nicht vorhanden' }, () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const D = require(DESK!);
  for (const r of [undefined, 'auto', 'low', 'normal', 'high', 100, 777, 5000]) {
    for (const [i, o] of [[1, 1], [1, 2], [3, 3], [20, 2]]) {
      const mine = (() => { try { return feeForSize(estimateSize(i, o), r as any); } catch { return 'ERR'; } })();
      const desk = (() => { try { return D.feeForSize(D.estimateSize(i, o), r); } catch { return 'ERR'; } })();
      assert.equal(mine, desk, `${i}/${o} @ ${r}`);
    }
  }
  const cases: [number[], number, number][] = [[[100_000], 50_000, 1], [[50_300], 50_000, 1], [[30_000, 20_000, 10_000], 45_000, 2], [[700, 700, 700], 1500, 1]];
  for (const [v, a, o] of cases) for (const r of ['auto', 'high']) assert.deepEqual(planCoins(v, a, o, r), D.planCoins(v, a, o, r));
});

test('Fee-Schätzung ohne feeSats folgt dem Desktop-Modul (100 sat/kB + 10 %, min 50), nicht der alten Formel', () => {
  assert.equal(estimateFeeSats(1, 2), feeForSize(estimateSize(1, 2)));
  assert.equal(estimateFeeSats(1, 2), 50);
  const oldFormula = Math.max(250, 200 + 1 * 180 + 2 * 34); // 448
  assert.equal(oldFormula, 448);
  assert.notEqual(estimateFeeSats(1, 2), oldFormula);
  assert.equal(estimateFeeSats(1, 1), 50); // 192 Byte * 110 / 1000 < 50
  assert.ok(estimateFeeSats(10, 2) >= 50);
  assert.equal(estimateFeeSats(10, 2), feeForSize(estimateSize(10, 2)));
});
