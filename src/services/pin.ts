import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { KV, makePin } from './pinCore';

const store: KV = {
  get: async (k) => (Platform.OS === 'web' ? globalThis.localStorage?.getItem(k) ?? null : SecureStore.getItemAsync(k, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY })),
  set: async (k, v) => {
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(k, v);
    else await SecureStore.setItemAsync(k, v, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  },
  del: async (k) => {
    if (Platform.OS === 'web') globalThis.localStorage?.removeItem(k);
    else await SecureStore.deleteItemAsync(k);
  },
};
export const pin = makePin(store);
export { PIN_LEN, MAX_TRIES, isValidPin, isWeakPin } from './pinCore';

import { makeThrottle } from './unlockThrottle';
/** r4 (Runde 3): Bremse für falsche Passwörter beim Entsperren. */
export const pwThrottle = makeThrottle(store);
