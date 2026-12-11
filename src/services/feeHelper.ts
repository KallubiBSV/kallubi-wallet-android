/**
 * r4 – Gebühren-Helfer: Sparsam / Normal / Schnell mit Betrag in sats + Fiat und einer kurzen Erklärung.
 *
 * 28.11.2026: GLEICH wie die Desktop-Wallet. Feste Sätze aus config/wallet.ts (FEE_RATES), KEINE Server-Abfrage mehr
 * (vorher ARC-Richtlinie bei taal/gorillapool – der Desktop fragt nie nach, beide Apps sollen gleich rechnen):
 *   Sparsam = low  = 100 sat/kB
 *   Normal  = auto = 110 sat/kB (Richtlinie 100 sat/kB + 10 %) – Standard, wie „Auto“ am Desktop
 *   Schnell = high = 500 sat/kB
 * Gebühr = feeForSize (mind. MIN_FEE_SATS = 50, Obergrenze MAX_FEE_SATS).
 */
import { FEE_AUTO_POLICY_RATE, FEE_RATES, MAX_FEE_RATE, MAX_FEE_SATS, MIN_FEE_RATE } from '../config/wallet';
import { feeForSize } from './fee';

export type FeeTier = 'economy' | 'normal' | 'fast';
/** Satz je Stufe (sat/kB) – dieselben Zahlen wie die Desktop-Voreinstellungen low/auto/high. */
export const TIER_RATE: Record<FeeTier, number> = { economy: FEE_RATES.low, normal: FEE_RATES.auto, fast: FEE_RATES.high };
export const DEFAULT_TIER: FeeTier = 'normal';

/** Fester Richtliniensatz (wie Desktop). Bleibt als Funktion, damit die Anzeige unverändert funktioniert. */
export function effectivePolicyRate(fetched: number | null = null): number {
  const base = fetched ?? FEE_AUTO_POLICY_RATE;
  return Math.min(MAX_FEE_RATE, Math.max(MIN_FEE_RATE, base));
}

/** Satz einer Stufe. Der zweite Parameter wird nicht mehr benutzt (früher ARC-Richtlinie). */
export function tierRate(tier: FeeTier, _policyRate?: number): number {
  const r = TIER_RATE[tier];
  if (!Number.isInteger(r)) throw new Error('Ungültige Gebührenstufe');
  return Math.min(MAX_FEE_RATE, Math.max(MIN_FEE_RATE, r));
}

export type FeeOption = { tier: FeeTier; rate: number; sats: number };

/** Optionen für eine Transaktion der geschätzten Größe (Bytes). Gebühr = feeForSize (mind. MIN_FEE_SATS, Obergrenze geprüft). */
export function buildFeeOptions(sizeBytes: number, policyRate?: number): FeeOption[] {
  return (['economy', 'normal', 'fast'] as FeeTier[]).map((tier) => {
    const rate = tierRate(tier, policyRate);
    return { tier, rate, sats: feeForSize(sizeBytes, rate) };
  });
}

export type FeeWarning = 'none' | 'high' | 'veryHigh' | 'blocked';
/**
 * Warnung bei auffällig hoher Gebühr:
 *  - blocked  : über der harten Obergrenze (Senden wird abgebrochen)
 *  - veryHigh : > 1 % des Betrags UND > 1000 sats
 *  - high     : > 5 % des Betrags UND > 200 sats (kleine Beträge: hohe Quote ist dann normal wegen Mindestgebühr)
 */
export function feeWarning(feeSats: number, amountSats: number): FeeWarning {
  if (!Number.isFinite(feeSats) || feeSats > MAX_FEE_SATS) return 'blocked';
  if (amountSats > 0) {
    const pct = (feeSats / amountSats) * 100;
    if (pct > 1 && feeSats > 1000) return 'veryHigh';
    if (pct > 5 && feeSats > 200) return 'high';
  }
  return 'none';
}

/** Benutzerdefinierter Satz: ganze Zahl, min/max wie in fee.ts. */
export { parseCustomRate } from './fee';
