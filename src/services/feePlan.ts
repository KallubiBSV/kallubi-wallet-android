/**
 * r2: Gebühr für das Senden-Formular planen (Netz: nur die UTXO-Listen aller eigenen Adressen,
 * die sendBsv() sowieso lädt). sendBsv() benutzt dasselbe Gebührenmodul, auch wenn feeSats fehlt.
 */
import { collectFunds } from './walletFunds';
import type { WalletCtx } from './hdChange';
import { CoinPlan, maxSendable, planCoins } from './fee';

export type FeePlan = CoinPlan & { rate: number; outputs: number };

export async function planSendFee(ctx: WalletCtx, outputsSats: number, outputs: number, rate: number): Promise<FeePlan> {
  const utxos = (await collectFunds(ctx)).coins; // r4 (Runde 4): Empfang + Wechselgeld-Kette
  const plan = planCoins(utxos.map((u) => u.value), outputsSats, outputs, rate);
  return { ...plan, rate, outputs };
}

export async function maxForSend(ctx: WalletCtx, otherSats: number, outputs: number, rate: number): Promise<number> {
  const utxos = (await collectFunds(ctx, { fresh: true })).coins; // r4 (Runde 4): Empfang + Wechselgeld-Kette; Nachtrag 9: Max wie Desktop immer frisch
  return maxSendable(utxos.map((u) => u.value), otherSats, outputs, rate);
}
