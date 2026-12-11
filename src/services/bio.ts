import { Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { withSystemDialog } from './appLock';

/**
 * Biometrie (Fingerabdruck / Gesicht).
 *
 * Vorher: Das Wallet-Passwort lag OHNE Schutz im SecureStore; die Biometrie-Abfrage
 * war nur eine Bildschirm-Abfrage davor.
 * Jetzt: Das Passwort liegt in einem Android-Keystore-Schlüssel, der NUR nach
 * erfolgreicher Biometrie entsperrt wird (requireAuthentication) und das Gerät
 * nie verlässt (WHEN_UNLOCKED_THIS_DEVICE_ONLY). Kommt ein neuer Fingerabdruck dazu,
 * macht Android den Schlüssel ungültig -> App fällt auf das Passwort zurück und
 * richtet die Biometrie danach neu ein.
 */

const legacyPwKey = (id: string) => `kallubi_bio_pw_${id}`; // alt, ungeschützt
const pwKey = (id: string) => `kallubi_bio_pw2_${id}`; // neu, biometrisch geschützt
const onKey = (id: string) => `kallubi_bio_on_${id}`;
const reenrollKey = (id: string) => `kallubi_bio_reenroll_${id}`;
const web = Platform.OS === 'web';

const authOpts = (prompt?: string): SecureStore.SecureStoreOptions => ({
  requireAuthentication: true,
  authenticationPrompt: prompt,
  keychainService: 'kallubi_bio_auth',
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
});

export type BioUnlockResult =
  | { status: 'ok'; password: string }
  | { status: 'cancelled' }
  | { status: 'invalidated' } // Fingerabdrücke geändert -> Passwort nötig, danach neu einrichten
  | { status: 'off' };

export async function bioAvailable(): Promise<boolean> {
  if (web) return false;
  try {
    const hw = await LocalAuthentication.hasHardwareAsync();
    const enrolled = await LocalAuthentication.isEnrolledAsync();
    return !!(hw && enrolled);
  } catch {
    return false;
  }
}

export async function isBioEnabled(walletId: string): Promise<boolean> {
  if (web || !walletId) return false;
  return (await SecureStore.getItemAsync(onKey(walletId))) === '1';
}

/** Soll die Biometrie nach dem nächsten Passwort-Login neu eingerichtet werden? */
export async function needsBioReenroll(walletId: string): Promise<boolean> {
  if (web || !walletId) return false;
  return (await SecureStore.getItemAsync(reenrollKey(walletId))) === '1';
}

/** Speichert das Passwort biometrisch geschützt. Android fragt dabei den Fingerabdruck ab. */
export async function enableBio(walletId: string, password: string, prompt: string): Promise<void> {
  if (web) throw new Error('Biometrics only on device');
  if (!(await bioAvailable())) throw new Error('Keine Biometrie eingerichtet');
  try {
    await SecureStore.deleteItemAsync(pwKey(walletId), authOpts());
  } catch {}
  try {
    // 1.0.4: Biometrie-Abfrage löst keine App-Wechsel-Sperre aus (keine Endlosschleife)
    await withSystemDialog('biometric', () => SecureStore.setItemAsync(pwKey(walletId), password, authOpts(prompt)));
  } catch (e) {
    throw new Error('Biometrie abgebrochen');
  }
  await SecureStore.setItemAsync(onKey(walletId), '1');
  await SecureStore.deleteItemAsync(reenrollKey(walletId));
  // altes ungeschütztes Passwort entfernen
  await SecureStore.deleteItemAsync(legacyPwKey(walletId));
}

export async function disableBio(walletId: string): Promise<void> {
  if (web || !walletId) return;
  try {
    await SecureStore.deleteItemAsync(pwKey(walletId), authOpts());
  } catch {}
  await SecureStore.deleteItemAsync(legacyPwKey(walletId));
  await SecureStore.deleteItemAsync(onKey(walletId));
  await SecureStore.deleteItemAsync(reenrollKey(walletId));
}

/** Gibt es noch ein Passwort im alten, ungeschützten Format? */
export async function hasLegacyBio(walletId: string): Promise<boolean> {
  if (web || !walletId) return false;
  return (await SecureStore.getItemAsync(legacyPwKey(walletId))) != null;
}

/**
 * Altes, ungeschütztes Passwort in den geschützten Speicher umziehen.
 * Bei Abbruch wird die alte Kopie trotzdem gelöscht und Biometrie zum Neu-Einrichten markiert.
 */
async function migrateLegacy(walletId: string, prompt: string): Promise<string | null> {
  const old = await SecureStore.getItemAsync(legacyPwKey(walletId));
  if (old == null) return null;
  try {
    await withSystemDialog('biometric', () => SecureStore.setItemAsync(pwKey(walletId), old, authOpts(prompt)));
    await SecureStore.deleteItemAsync(legacyPwKey(walletId));
    return old;
  } catch {
    await SecureStore.deleteItemAsync(legacyPwKey(walletId));
    await SecureStore.setItemAsync(reenrollKey(walletId), '1');
    return null;
  }
}

export async function unlockWithBio(walletId: string, prompt: string): Promise<BioUnlockResult> {
  if (web || !(await isBioEnabled(walletId))) return { status: 'off' };

  // Migration vom alten Format (einmalig)
  if (await hasLegacyBio(walletId)) {
    const pw = await migrateLegacy(walletId, prompt);
    return pw ? { status: 'ok', password: pw } : { status: 'cancelled' };
  }

  let pw: string | null;
  try {
    pw = await withSystemDialog('biometric', () => SecureStore.getItemAsync(pwKey(walletId), authOpts(prompt)));
  } catch {
    return { status: 'cancelled' };
  }
  if (pw == null) {
    // Schlüssel ungültig (z. B. neuer Fingerabdruck): aufräumen, Passwort verlangen, danach neu einrichten
    try {
      await SecureStore.deleteItemAsync(pwKey(walletId), authOpts());
    } catch {}
    await SecureStore.setItemAsync(reenrollKey(walletId), '1');
    return { status: 'invalidated' };
  }
  return { status: 'ok', password: pw };
}
