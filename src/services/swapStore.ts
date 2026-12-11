/** r2: Swap-Verlauf (nur IDs, Beträge, Adressen – keine Schlüssel) im SecureStore. */
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

export type SwapRecord = {
  id: string; from: string; to: string; amount: string; toAmount?: string;
  payout: string; refund: string; payinAddress: string; payinExtraId?: string | null;
  sats?: number; status: string; demo: boolean; createdAt: number; depositTxid?: string;
  /** r4: Anbieter (Kauf = changenow, Verkauf = exolix) */
  provider?: 'changenow' | 'exolix';
};
const KEY = 'kallubi_swaps_v1_main';
const MAX = 50;

export async function loadSwaps(): Promise<SwapRecord[]> {
  try {
    const raw = Platform.OS === 'web' ? globalThis.localStorage?.getItem(KEY) ?? null : await SecureStore.getItemAsync(KEY);
    const j = raw ? JSON.parse(raw) : [];
    return Array.isArray(j) ? j.filter((r) => r && typeof r.id === 'string').slice(0, MAX) : [];
  } catch {
    return [];
  }
}
export async function saveSwaps(list: SwapRecord[]): Promise<void> {
  const raw = JSON.stringify(list.slice(0, MAX));
  if (Platform.OS === 'web') globalThis.localStorage?.setItem(KEY, raw);
  else await SecureStore.setItemAsync(KEY, raw);
}
export async function upsertSwap(r: SwapRecord): Promise<SwapRecord[]> {
  const list = await loadSwaps();
  const i = list.findIndex((x) => x.id === r.id);
  const next = i >= 0 ? list.map((x, j) => (j === i ? { ...x, ...r } : x)) : [r, ...list];
  await saveSwaps(next);
  return next;
}
