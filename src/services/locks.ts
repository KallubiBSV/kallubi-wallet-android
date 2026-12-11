import * as RNSecureStore from 'expo-secure-store'
import { Platform } from 'react-native'

import type { AppLock } from './lockTypes'
export type { AppLock } from './lockTypes'
export { activeLockedSats, locksForAddress } from './lockTypes'

const KEY = 'kallubi_app_locks_v3'
/** Android: SecureStore (Keystore). Web (nur Vorschau/Tests): localStorage. */
const SecureStore = {
  getItemAsync: async (k: string): Promise<string | null> =>
    Platform.OS === 'web' ? globalThis.localStorage?.getItem(k) ?? null : RNSecureStore.getItemAsync(k),
  setItemAsync: async (k: string, v: string): Promise<void> => {
    if (Platform.OS === 'web') { globalThis.localStorage?.setItem(k, v); return }
    await RNSecureStore.setItemAsync(k, v)
  },
}

export async function loadLocks(): Promise<AppLock[]> {
  try {
    const raw = await SecureStore.getItemAsync(KEY)
    if (!raw) {
      // Migration von v2 falls vorhanden
      const old = await SecureStore.getItemAsync('kallubi_app_locks_v2')
      if (old) {
        const list = JSON.parse(old)
        if (Array.isArray(list)) {
          const migrated: AppLock[] = list.map((l: any) => ({
            id: String(l.id),
            sats: Number(l.sats),
            unlockUnix: Number(l.unlockUnix),
            walletAddress: String(l.walletAddress),
            createdAt: Number(l.createdAt ?? Date.now()),
            releasedAt: l.releasedAt ? Number(l.releasedAt) : undefined,
            status: (l.status === 'released' ? 'released' : 'active') as AppLock['status'],
          }))
          await SecureStore.setItemAsync(KEY, JSON.stringify(migrated))
          return migrated
        }
      }
      return []
    }
    const list = JSON.parse(raw)
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

export async function saveLocks(list: AppLock[]): Promise<void> {
  await SecureStore.setItemAsync(KEY, JSON.stringify(list))
}

export async function addLock(
  entry: Omit<AppLock, 'status' | 'releasedAt'>
): Promise<void> {
  const list = await loadLocks()
  list.unshift({ ...entry, status: 'active' })
  await saveLocks(list)
}

/** Nach Ablauf: freigeben → Historie, nicht löschen */
export async function releaseLock(id: string): Promise<void> {
  const list = await loadLocks()
  const next = list.map((x) =>
    x.id === id
      ? { ...x, status: 'released' as const, releasedAt: Date.now() }
      : x
  )
  await saveLocks(next)
}

