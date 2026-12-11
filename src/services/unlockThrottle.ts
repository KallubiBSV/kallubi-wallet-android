/**
 * r4 (Runde 3): Bremse für falsche PASSWORT-Eingaben beim Entsperren (die PIN hat ihren eigenen Zähler: 5 Versuche, dann gelöscht).
 * Ab 5 Fehlversuchen in Folge wartet die App 30 s, dann verdoppelt sich die Wartezeit je Fehlversuch (max. 1 h).
 * Wirkt gegen Ausprobieren mit dem entsperrten Handy; ersetzt kein starkes Passwort (wer den Speicher offline kopiert, ist nicht gebremst).
 * Zustand in KV (SecureStore); nicht lesbar/kaputt = Wartezeit (fail-closed). Reine Logik → getestet.
 */
import type { KV } from './pinCore';

export const FREE_TRIES = 4;
export const BASE_DELAY_MS = 30_000;
export const MAX_DELAY_MS = 3_600_000;
const key = (id: string) => `kallubi_pw_fail_${id}`;

export function delayForFailures(n: number): number {
  if (n <= FREE_TRIES) return 0;
  return Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** (n - FREE_TRIES - 1));
}

type State = { n: number; last: number };
function parse(raw: string | null, now: number): State {
  if (raw == null) return { n: 0, last: 0 };
  try {
    const j = JSON.parse(raw);
    if (Number.isInteger(j?.n) && j.n >= 0 && Number.isFinite(j?.last)) return { n: j.n, last: Math.min(j.last, now) };
  } catch { /* unten */ }
  return { n: FREE_TRIES + 1, last: now }; // kaputt → wie ein frischer Fehlversuch jenseits der freien Versuche
}

export function makeThrottle(kv: KV, nowFn: () => number = Date.now) {
  return {
    /** Verbleibende Wartezeit in ms (0 = darf probieren). */
    async waitMs(walletId: string): Promise<number> {
      const now = nowFn();
      const st = parse(await kv.get(key(walletId)), now);
      return Math.max(0, st.last + delayForFailures(st.n) - now);
    },
    async fail(walletId: string): Promise<void> {
      const now = nowFn();
      const st = parse(await kv.get(key(walletId)), now);
      await kv.set(key(walletId), JSON.stringify({ n: st.n + 1, last: now }));
    },
    async ok(walletId: string): Promise<void> {
      await kv.del(key(walletId));
    },
    /**
     * Wie Desktop createLockout.run und wie die PIN: Versuch zählt VOR der Prüfung.
     * Erfolg setzt zurück. Jeder Fehler der Prüfung bleibt ein gezählter Versuch
     * (App-Abbruch mitten in scrypt schenkt keinen freien Versuch).
     */
    async run<T>(walletId: string, fn: () => Promise<T> | T): Promise<T> {
      const now = nowFn();
      const st = parse(await kv.get(key(walletId)), now);
      const wait = Math.max(0, st.last + delayForFailures(st.n) - now);
      if (wait > 0) throw new Error('UNLOCK_WAIT:' + Math.ceil(wait / 1000));
      await kv.set(key(walletId), JSON.stringify({ n: st.n + 1, last: now }));
      try {
        const r = await fn();
        await kv.del(key(walletId));
        return r;
      } catch (e) {
        throw e;
      }
    },
  };
}
