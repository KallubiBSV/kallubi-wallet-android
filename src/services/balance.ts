/**
 * r2: Hilfen für ein Guthaben, das nach dem Senden sofort stimmt (Bug "alter Saldo nach Senden").
 * Reine Funktionen – getestet in tests/balance.test.ts.
 */

/** Nur die NEUESTE Abfrage darf das Guthaben setzen (ältere, langsamere Antworten werden verworfen). */
export function createLatestGuard() {
  let n = 0;
  return {
    next: () => ++n,
    isLatest: (id: number) => id === n,
  };
}

/**
 * Sofort-Anzeige nach erfolgreichem Broadcast:
 * neues Guthaben = alt − (Summe der ausgegebenen Coins) + Wechselgeld = alt − (Beträge + Gebühr).
 */
export function balanceAfterSend(prev: number | null, totalSats: number): number | null {
  if (prev == null || !Number.isFinite(totalSats) || totalSats <= 0) return prev;
  return Math.max(0, prev - Math.round(totalSats));
}

/** Abstand der automatischen Aktualisierung im Vordergrund. */
export const BALANCE_POLL_MS = 30_000;
/** Nachfass-Abfragen nach dem Senden (Server zieht nach). */
export const AFTER_SEND_REFRESH_MS = [4_000, 15_000, 45_000];
