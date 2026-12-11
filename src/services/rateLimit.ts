/**
 * r22: Server-Limit (HTTP 429) beim Wiederherstellungs-Scan – GLEICHE Regel wie Desktop (wallet-ratelimit.cjs).
 * Vorher: wiederholte 429 → Suche brach mit „HTTP 429“ ab. Jetzt: bei 429 länger warten (5 s, 15 s, 30 s) und neu versuchen;
 * erst danach Abbruch mit klarer Meldung RATE_LIMITED („bitte in einer Minute nochmal“). Andere Fehler werden hier NICHT wiederholt.
 * Fehler werden nie als „leer“ gewertet.
 */
export const RATE_WAITS_MS: readonly number[] = Object.freeze([5000, 15000, 30000]);
export function isRateLimit(e: unknown): boolean {
  const x = e as { message?: unknown; status?: unknown } | null;
  return /\b429\b/.test(String(x?.message ?? '')) || x?.status === 429;
}
export async function withRateRetry<T>(fn: () => Promise<T>, waits: readonly number[] = RATE_WAITS_MS, onWait?: (ms: number) => void): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (!isRateLimit(e)) throw e;
      if (i >= waits.length) throw Object.assign(new Error('RATE_LIMITED'), { code: 'RATE_LIMITED' });
      try { onWait?.(waits[i] as number); } catch { /* Anzeige egal */ }
      await new Promise((r) => setTimeout(r, waits[i]));
    }
  }
}
