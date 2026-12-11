import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as FH from '../src/services/feeHelper';
import { DEFAULT_TIER, TIER_RATE, buildFeeOptions, effectivePolicyRate, feeWarning, tierRate } from '../src/services/feeHelper';
import { estimateSize, feeForSize } from '../src/services/fee';
import { FEE_RATES, MAX_FEE_SATS } from '../src/config/wallet';

test('28.11.: Stufen = Desktop-Sätze low/auto/high; Standard „Normal“ = Desktop „Auto“ (110 sat/kB)', () => {
  assert.equal(tierRate('economy'), FEE_RATES.low);
  assert.equal(tierRate('normal'), FEE_RATES.auto);
  assert.equal(tierRate('fast'), FEE_RATES.high);
  assert.equal(tierRate('normal', 999), FEE_RATES.auto); // alter Richtlinien-Parameter hat keinen Einfluss mehr
  assert.equal(DEFAULT_TIER, 'normal');
  assert.deepEqual(TIER_RATE, { economy: 100, normal: 110, fast: 500 });
});

test('Optionen für 1 Eingang/2 Ausgänge: Standard 50 sats wie Desktop, Fast = 113 sats', () => {
  const size = estimateSize(1, 2);
  const o = buildFeeOptions(size);
  assert.deepEqual(o.map((x) => x.tier), ['economy', 'normal', 'fast']);
  assert.deepEqual(o.map((x) => x.rate), [100, 110, 500]);
  assert.deepEqual(o.map((x) => x.sats), [50, 50, 113]);
  for (const x of o) assert.equal(x.sats, feeForSize(size, x.rate));
  assert.equal(o[1].sats, feeForSize(size, 'auto'));
});

test('Standardstufe = Desktop „Auto“ für 1–20 Eingänge (gleiche Gebühr)', () => {
  for (let n = 1; n <= 20; n++) {
    const size = estimateSize(n, 2);
    assert.equal(buildFeeOptions(size).find((x) => x.tier === DEFAULT_TIER)!.sats, feeForSize(size, 'auto'), 'n=' + n);
  }
});

test('Keine Server-Abfrage für die Gebühr mehr (wie Desktop)', () => {
  assert.equal((FH as any).fetchPolicyRate, undefined);
  assert.equal((FH as any).POLICY_URLS, undefined);
});

test('Große Transaktion (10 Eingänge): Gebühr wächst mit der Größe', () => {
  const o = buildFeeOptions(estimateSize(10, 2));
  assert.deepEqual(o.map((x) => x.sats), [156, 172, 779]);
});

test('Effektiver Satz: nie unter App-Minimum 100, nie über Obergrenze; ohne Netz Standard 100', () => {
  assert.equal(effectivePolicyRate(null), 100);
  assert.equal(effectivePolicyRate(50), 100);
  assert.equal(effectivePolicyRate(300), 300);
  assert.equal(effectivePolicyRate(1e9), 5000);
});

test('Warnung bei absurden Gebühren', () => {
  assert.equal(feeWarning(50, 100_000), 'none');
  assert.equal(feeWarning(50, 100), 'none'); // winziger Betrag: Mindestgebühr, kein Alarm
  assert.equal(feeWarning(779, 1_000_000), 'none');
  assert.equal(feeWarning(1500, 100_000), 'veryHigh');
  assert.equal(feeWarning(400, 5_000), 'high');
  assert.equal(feeWarning(MAX_FEE_SATS + 1, 1e9), 'blocked');
  assert.equal(feeWarning(NaN, 1), 'blocked');
});
