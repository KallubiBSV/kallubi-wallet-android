/**
 * Offline senden (Beta, nur Testnet): Anschlüsse des gemeinsamen Controllers (kallubi-offline) an diese Wallet.
 * Speicher = SecureStore (Web: localStorage), Kette = die vorhandenen, geprüften Abfragen/Broadcast-Funktion.
 * Es wird KEIN Schlüssel und KEIN Seed berührt; gespeichert sind nur öffentliche Adressen und offene Zahlungsanfragen.
 */
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { walletChain } from './walletChain';
import { OfflineController, STORE_KEY, type KV } from '@/vendor/kallubi-offline/kallubi-offline';

export const secureKv: KV = {
  async get(key) {
    if (Platform.OS === 'web') return globalThis.localStorage?.getItem(key) ?? null;
    return SecureStore.getItemAsync(key);
  },
  async set(key, value) {
    if (Platform.OS === 'web') {
      globalThis.localStorage?.setItem(key, value);
      return;
    }
    await SecureStore.setItemAsync(key, value);
  },
};

const DISCLAIMER_KEY = 'kallubi.offline.disclaimer.v1';
export const DISCLAIMER_VERSION = '1';
/** R3 (Punkt 13): Mainnet hat einen EIGENEN Hinweis – Zustimmung im Testnet gilt nicht für echtes Geld. */
const keyFor = (net: 'main' | 'test') => (net === 'main' ? DISCLAIMER_KEY + '.main' : DISCLAIMER_KEY);
export async function offlineDisclaimerAccepted(kv: KV = secureKv, net: 'main' | 'test' = 'test'): Promise<boolean> {
  return (await kv.get(keyFor(net))) === DISCLAIMER_VERSION;
}
export async function acceptOfflineDisclaimer(kv: KV = secureKv, net: 'main' | 'test' = 'test'): Promise<void> {
  await kv.set(keyFor(net), DISCLAIMER_VERSION);
}

let shared: OfflineController | null = null;
/** Ein Controller pro App-Lauf (er serialisiert alle Schreibzugriffe). */
export function offlineController(): OfflineController {
  if (!shared) shared = new OfflineController({ kv: secureKv, chain: walletChain });
  return shared;
}
export { STORE_KEY };
