/**
 * r22 (Wiederherstellung 29.11.2026, Freigabe Kallubi 11:00): BIP39-Passphrase – GLEICHE Regel wie Desktop (wallet-passphrase.cjs).
 *
 * Vorher: Android schnitt Leerzeichen am Anfang/Ende ab (trim), Desktop nicht. „geheim “ ergab also zwei verschiedene Wallets.
 * Jetzt (beide Apps):
 *  - NEUE Wallet: Passphrase mit Leerzeichen am Anfang/Ende wird abgelehnt (PASSPHRASE_EDGE_SPACE). Nichts wird still verändert.
 *  - Wiederherstellen: die Passphrase wird GENAU so benutzt, wie sie eingegeben wurde. Hat sie Leerzeichen am Rand, wird zusätzlich die
 *    gekürzte Form gesucht (so wurden ältere Android-Wallets angelegt). Gewählt wird die erste Form mit Verlauf (genau eingegeben zuerst).
 * Reine Funktionen.
 */
export function hasEdgeSpace(pp: unknown): boolean {
  const s = String(pp ?? '');
  return s !== s.trim();
}
export function assertNewPassphrase(pp: unknown): string {
  if (hasEdgeSpace(pp)) throw Object.assign(new Error('PASSPHRASE_EDGE_SPACE'), { code: 'PASSPHRASE_EDGE_SPACE' });
  return String(pp ?? '');
}
/** Zu suchende Formen: [genau] oder [genau, gekürzt]. */
export function passphraseVariants(pp: unknown): string[] {
  const s = String(pp ?? '');
  return s === s.trim() ? [s] : [s, s.trim()];
}
/** usedCounts[i] = Anzahl Funde (TX) mit Form i → Index der zu benutzenden Form (0 = genau eingegeben). */
export function pickVariant(usedCounts: number[]): number {
  for (let i = 0; i < (usedCounts ?? []).length; i++) if (Number(usedCounts[i]) > 0) return i;
  return 0;
}

/** r22: Passwort-Länge in Zeichen (Code-Points, ein Emoji = 1) – gleich wie Desktop `[...pw].length`. */
export function pwLength(pw: string): number {
  return Array.from(String(pw ?? '')).length;
}
