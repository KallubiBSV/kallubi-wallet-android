/**
 * r2: Größenabhängige Netzgebühr – 1:1 die Regeln der Desktop-Wallet r4 (wallet-fee.cjs).
 * Reine Funktionen (kein Netz, kein Speicher) → in tests/fee.test.ts gegen den Desktop-Code geprüft.
 */
import {
  DUST_LIMIT_SATS, FEE_RATE_DEFAULT, FEE_RATES, MAX_FEE_RATE, MAX_FEE_SATS, MIN_FEE_RATE, MIN_FEE_SATS,
  TX_INPUT_BYTES, TX_OUTPUT_BYTES, TX_OVERHEAD_BYTES,
} from '../config/wallet';

/** Geschätzte Größe einer P2PKH-Transaktion in Byte. */
export function estimateSize(inputs: number, outputs: number): number {
  if (!Number.isInteger(inputs) || inputs < 1 || !Number.isInteger(outputs) || outputs < 1) throw new Error('Größenschätzung: ungültige Anzahl');
  return TX_OVERHEAD_BYTES + inputs * TX_INPUT_BYTES + outputs * TX_OUTPUT_BYTES;
}

/** Gebührensatz: Name (auto/low/normal/high) oder Zahl in sat/kB. */
export function normalizeRate(rate?: string | number | null): number {
  if (rate == null || rate === '') return FEE_RATE_DEFAULT;
  if (typeof rate === 'string' && Object.prototype.hasOwnProperty.call(FEE_RATES, rate)) return (FEE_RATES as Record<string, number>)[rate];
  const r = Number(rate);
  if (!Number.isFinite(r)) throw new Error('Ungültiger Gebührensatz');
  if (r < MIN_FEE_RATE) throw new Error('Gebührensatz zu niedrig (min. ' + MIN_FEE_RATE + ' sat/kB)');
  if (r > MAX_FEE_RATE) throw new Error('Gebührensatz zu hoch (max. ' + MAX_FEE_RATE + ' sat/kB)');
  return r;
}

export function checkFeeCap(fee: number): number {
  if (!Number.isSafeInteger(fee) || fee < 0) throw new Error('Ungültige Gebühr');
  if (fee > MAX_FEE_SATS) throw new Error('Gebühr ' + fee + ' sats über Obergrenze ' + MAX_FEE_SATS + ' sats – Senden abgebrochen');
  return fee;
}

export function feeForSize(sizeBytes: number, rate?: string | number | null): number {
  const size = Number(sizeBytes);
  if (!Number.isFinite(size) || size <= 0) throw new Error('Ungültige TX-Größe');
  const fee = Math.max(MIN_FEE_SATS, Math.ceil((size * normalizeRate(rate)) / 1000));
  return checkFeeCap(fee);
}

export type CoinPlan = { count: number; sum: number; fee: number; change: number };

/**
 * Münzauswahl mit Gebühr (größte zuerst) – gleiche Reihenfolge wie selectUtxos() in send.ts.
 * change 0 = kein Wechselgeld-Ausgang (Rest unter der Staubgrenze geht an die Gebühr).
 */
/**
 * r24 (Kallubi 12:32 „sicher und gleich“): 1-sat-Münzen können Ordinals/Inscriptions tragen (auch ohne sichtbare Inscription) –
 * sie werden NIE ausgegeben, weder für den Betrag noch für die Gebühr (gleiche Regel wie Desktop wallet-fee.cjs).
 */
export const ORDINAL_SATS = 1;
export function isSpendableValue(v: number): boolean {
  return Number.isSafeInteger(v) && v > ORDINAL_SATS;
}
export function spendableError(): Error & { code?: string } {
  const e = new Error('Nicht genug ausgebbares Guthaben – 1-sat-Münzen (Ordinals) werden nie ausgegeben') as Error & { code?: string };
  e.code = 'INSUFFICIENT_SPENDABLE';
  return e;
}

export function planCoins(values: number[], amount: number, outputs: number, rate?: string | number | null): CoinPlan {
  const r = normalizeRate(rate);
  const v = values.filter(isSpendableValue).sort((a, b) => b - a);
  let sum = 0;
  for (let n = 1; n <= v.length; n++) {
    sum += v[n - 1];
    const feeChange = feeForSize(estimateSize(n, outputs + 1), r);
    if (sum >= amount + feeChange + DUST_LIMIT_SATS) return { count: n, sum, fee: feeChange, change: sum - amount - feeChange };
    const feeNoChange = feeForSize(estimateSize(n, outputs), r);
    if (sum >= amount + feeNoChange) {
      const fee = sum - amount;
      checkFeeCap(fee);
      return { count: n, sum, fee, change: 0 };
    }
  }
  if (values.some((x) => x === ORDINAL_SATS)) throw spendableError();
  const e = new Error('Guthaben reicht nicht (inkl. Gebühr)') as Error & { code?: string };
  e.code = 'INSUFFICIENT';
  throw e;
}

/** r24: Ergebnis wie Desktop wallet-core.cjs maxSendable (sats, fee, inputs, partial). */
export type MaxPlan = { sats: number; fee: number; inputs: number; partial: boolean };

/**
 * r24 (Kallubi 12:32 „sicher und gleich“): Höchstbetrag für EINEN weiteren Empfänger – GLEICHE Rechnung wie Desktop
 * wallet-core.cjs maxSendable (0 sats Unterschied):
 *  - Münzen ≤ ihrer eigenen Eingangsgebühr + 2 sats (marginal, z. B. 1-sat-Ordinals) werden NIE mitgenommen,
 *  - feste Reserve 8 Byte (Rest unter der Staubgrenze fällt der Gebühr zu, nie ein Wechselgeld-Ausgang),
 *  - sprengt die Gebühr die Obergrenze, nur die größten Münzen (partial),
 *  - Ergebnis unter der Staubgrenze → 0.
 * otherOutputsSats = andere Empfänger + gesperrte Beträge (Desktop: reserved), outputs = Zahl aller Ausgänge.
 */
export function maxSendPlan(values: number[], otherOutputsSats: number, outputs: number, rate?: string | number | null): MaxPlan {
  const all = (values || []).map(Number).filter((v) => Number.isSafeInteger(v) && v > 0);
  if (!all.length) return { sats: 0, fee: 0, inputs: 0, partial: false };
  const r = normalizeRate(rate);
  const outs = Math.max(1, Math.floor(Number(outputs) || 1));
  const vals = all.slice().sort((a, b) => b - a);
  const marginal = Math.ceil((TX_INPUT_BYTES * r) / 1000) + 2;
  const feeFor = (n: number) => feeForSize(estimateSize(n, outs) + 8, r);
  let n = vals.length;
  while (n > 0 && (vals[n - 1] as number) <= marginal) n--;
  while (n > 0) {
    try { feeFor(n); break; } catch { n -= Math.max(1, Math.floor(n / 50)); }
  }
  if (n <= 0) return { sats: 0, fee: 0, inputs: 0, partial: false };
  while (n < vals.length && (vals[n] as number) > marginal) { try { feeFor(n + 1); } catch { break; } n++; }
  const sum = vals.slice(0, n).reduce((a, b) => a + b, 0);
  const fee = feeFor(n);
  const partial = n < all.length;
  const other = Math.max(0, Math.floor(Number(otherOutputsSats) || 0));
  const sats = sum - fee - other;
  if (sats < DUST_LIMIT_SATS) return { sats: 0, fee, inputs: n, partial };
  return { sats, fee, inputs: n, partial };
}

/** Höchster Betrag (sats) – siehe maxSendPlan. 0 wenn nichts übrig. */
export function maxSendable(values: number[], otherOutputsSats: number, outputs: number, rate?: string | number | null): number {
  return maxSendPlan(values, otherOutputsSats, outputs, rate).sats;
}

/** Text-Eingabe "eigener Satz" (sat/kB) prüfen. */
export function parseCustomRate(text: string): number {
  const n = Number(String(text ?? '').trim());
  if (!Number.isInteger(n)) throw new Error('Satz als ganze Zahl in sat/kB');
  return normalizeRate(n);
}
