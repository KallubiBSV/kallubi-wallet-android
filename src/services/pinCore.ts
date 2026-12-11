/**
 * r4 – PIN-Sperre (reine Logik, Speicher austauschbar → getestet in tests/pin.test.ts).
 *
 * Aufbau: Die PIN (6 Ziffern) verschlüsselt das Wallet-Passwort (AES-GCM, Schlüssel = scrypt aus PIN + Zufalls-Salt,
 * gleiche Parameter wie die Wallet-Verschlüsselung: N=2^15, r=8, p=1). Der Datensatz liegt im Android-Keystore-gestützten SecureStore.
 * Nach 5 falschen Versuchen wird der Datensatz GELÖSCHT → danach nur noch mit dem Passwort entsperrbar.
 * Alte PIN-Datensätze (v3, PBKDF2 50 000) werden nach erfolgreichem Entsperren geprüft und erst dann als v4 (scrypt) neu gespeichert.
 * Scheitert das Umschreiben, bleibt der alte Datensatz stehen – das Wallet selbst wird nicht angefasst.
 * Grenzen (ehrlich): Wer das Gerät übernimmt und den Datensatz auslesen kann, könnte 10^6 PINs offline durchprobieren.
 * scrypt macht das deutlich teurer als PBKDF2 (auf mittleren Handys typisch etwa 1–2 s je Versuch).
 * Die PIN ist eine Bequemlichkeits-Sperre (Schutz vor neugierigen Blicken), kein Ersatz für ein starkes Passwort.
 */
import { decryptSeedAsync, encryptSeedAsync, needsKdfUpgrade } from './crypto';

export interface KV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  del(key: string): Promise<void>;
}
export const PIN_LEN = 6;
export const MAX_TRIES = 5;
const blobKey = (id: string) => `kallubi_pin_blob_${id}`;
const triesKey = (id: string) => `kallubi_pin_tries_${id}`;

export const isValidPin = (pin: string) => new RegExp(`^\\d{${PIN_LEN}}$`).test(pin);
/** Zu einfache PINs ablehnen (000000, 123456, 654321, 121212 …). */
export function isWeakPin(pin: string): boolean {
  if (!isValidPin(pin)) return true;
  if (/^(\d)\1+$/.test(pin)) return true;
  const d = pin.split('').map(Number);
  const asc = d.every((x, i) => i === 0 || x === d[i - 1] + 1);
  const desc = d.every((x, i) => i === 0 || x === d[i - 1] - 1);
  if (asc || desc) return true;
  if (/^(\d\d)\1\1$/.test(pin) || /^(\d\d\d)\1$/.test(pin)) return true;
  return false;
}

export function makePin(kv: KV) {
  return {
    async has(walletId: string): Promise<boolean> {
      return !!(await kv.get(blobKey(walletId)));
    },
    async setup(walletId: string, pin: string, password: string): Promise<void> {
      if (!isValidPin(pin)) throw new Error('PIN_FORMAT');
      if (isWeakPin(pin)) throw new Error('PIN_WEAK');
      await kv.set(blobKey(walletId), await encryptSeedAsync(password, pin)); // v4 scrypt; nie wieder PBKDF2 schreiben
      await kv.set(triesKey(walletId), '0');
    },
    async remove(walletId: string): Promise<void> {
      await kv.del(blobKey(walletId));
      await kv.del(triesKey(walletId));
    },
    async triesLeft(walletId: string): Promise<number> {
      const n = Number((await kv.get(triesKey(walletId))) ?? '0');
      return Math.max(0, MAX_TRIES - (Number.isFinite(n) ? n : 0));
    },
    /** Gibt das Wallet-Passwort zurück oder wirft PIN_WRONG:<übrig> / PIN_LOCKED (Datensatz gelöscht) / PIN_OFF. */
    async unlock(walletId: string, pin: string): Promise<string> {
      const blob = await kv.get(blobKey(walletId));
      if (!blob) throw new Error('PIN_OFF');
      // r4 (Runde 3): Zähler ist FAIL-CLOSED – nicht lesbar/keine Zahl = ausgeschöpft; Versuch wird VOR der Prüfung gezählt
      // (App-Abbruch mitten in der Prüfung schenkt keinen freien Versuch) und bei Erfolg zurückgesetzt.
      const rawTries = await kv.get(triesKey(walletId));
      const tries = rawTries == null ? 0 : /^\d{1,6}$/.test(rawTries) ? Number(rawTries) : -1;
      if (!Number.isInteger(tries) || tries < 0 || tries >= MAX_TRIES) {
        await this.remove(walletId);
        throw new Error('PIN_LOCKED');
      }
      const t = tries + 1;
      await kv.set(triesKey(walletId), String(t));
      try {
        if (!isValidPin(pin)) throw new Error('bad');
        const pw = await decryptSeedAsync(blob, pin);
        await kv.set(triesKey(walletId), '0');
        // r10b: alten PBKDF2-Datensatz nach erfolgreicher Prüfung auf scrypt umstellen.
        // Erst schreiben, wenn der neue Datensatz sich mit derselben PIN wieder öffnen lässt.
        // Bei jedem Fehler bleibt der alte Datensatz – das Wallet und sein Passwort sind unberührt.
        if (needsKdfUpgrade(blob)) {
          try {
            const next = await encryptSeedAsync(pw, pin);
            if ((await decryptSeedAsync(next, pin)) === pw) await kv.set(blobKey(walletId), next);
          } catch { /* alter Datensatz bleibt */ }
        }
        return pw;
      } catch {
        if (t >= MAX_TRIES) {
          await this.remove(walletId);
          throw new Error('PIN_LOCKED');
        }
        throw new Error('PIN_WRONG:' + (MAX_TRIES - t));
      }
    },
  };
}
