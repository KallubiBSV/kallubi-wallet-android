import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { Net, walletNet, walletsForNet } from './network';

const KEY = 'kallubi_wallets_v1';

export type StoredWallet = {
  id: string;
  name: string;
  address: string;
  path: string;
  encryptedMnemonic: string;
  createdAt: number;
  /** r3: Netz der Wallet. Fehlt das Feld (alte Wallets) = Mainnet. */
  network?: Net;
  /** r4: false = Seed-Sicherung noch nicht bestätigt → Erinnerung auf der Übersicht. Fehlt das Feld = bestätigt. */
  backupConfirmed?: boolean;
  /** r22: beim Wiederherstellen gefundene weitere Pfade desselben Seeds (nur Pfade – Adressen werden immer neu abgeleitet). */
  knownPaths?: string[];
};

export { walletNet, walletsForNet };

async function readRaw(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return globalThis.localStorage?.getItem(KEY) ?? null;
  }
  return SecureStore.getItemAsync(KEY);
}

async function writeRawKey(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    globalThis.localStorage?.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function writeRaw(value: string): Promise<void> {
  if (Platform.OS === 'web') {
    globalThis.localStorage?.setItem(KEY, value);
    return;
  }
  await SecureStore.setItemAsync(KEY, value);
}

function parseList(raw: string): StoredWallet[] | null {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as StoredWallet[]) : null;
  } catch {
    return null;
  }
}

export async function loadWallets(): Promise<StoredWallet[]> {
  const raw = await readRaw();
  if (!raw) return [];
  return parseList(raw) ?? [];
}

/**
 * r4: Schreiben nie blind über einen unlesbaren Bestand. Ist der gespeicherte Text beschädigt (kein gültiges JSON),
 * wird er VORHER unter einem Sicherungsschlüssel abgelegt – sonst würde eine neue Wallet alle alten, verschlüsselten
 * Wallets unwiederbringlich überschreiben.
 */
export async function saveWallets(list: StoredWallet[]): Promise<void> {
  const old = await readRaw();
  if (old && parseList(old) == null) {
    await writeRawKey(KEY + '_corrupt_backup', old);
  }
  await writeRaw(JSON.stringify(list));
}

/** r4: Lesen-Ändern-Schreiben nacheinander (zwei gleichzeitige upsert-Aufrufe dürfen sich nicht gegenseitig überschreiben). */
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

export function upsertWallet(w: StoredWallet): Promise<void> {
  return serial(async () => {
    const list = await loadWallets();
    const i = list.findIndex((x) => x.id === w.id);
    if (i >= 0) list[i] = w;
    else list.push(w);
    await saveWallets(list);
  });
}

export function deleteWallet(id: string): Promise<void> {
  return serial(async () => {
    const list = (await loadWallets()).filter((x) => x.id !== id);
    await saveWallets(list);
  });
}

/** r4 (Runde 3): beliebige Änderung an der Liste, nacheinander mit allen anderen Schreibzugriffen (kein „verlorenes Update“). */
export function mutateWallets(fn: (list: StoredWallet[]) => StoredWallet[]): Promise<StoredWallet[]> {
  return serial(async () => {
    const next = fn(await loadWallets());
    await saveWallets(next);
    return next;
  });
}
