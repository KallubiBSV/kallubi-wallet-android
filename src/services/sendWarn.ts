/** r4: Zusatz-Warnungen im Sende-Bestätigungsdialog (H9): „alles senden“ und große Beträge. */
export const LARGE_SEND_SATS = 100_000_000; // 1 BSV
export const LARGE_SEND_SHARE = 0.9; // ≥ 90 % des verfügbaren Guthabens

export type SendWarn = { isMax: boolean; isLarge: boolean };

/** totalSats = Beträge + Gebühr; spendableSats = verfügbares Guthaben (ohne Gesperrtes) oder null, wenn unbekannt. */
export function sendWarnings(totalSats: number, spendableSats: number | null): SendWarn {
  const isMax = spendableSats != null && spendableSats > 0 && totalSats >= spendableSats - 1;
  const isLarge = !isMax && (totalSats >= LARGE_SEND_SATS || (spendableSats != null && spendableSats > 0 && totalSats / spendableSats >= LARGE_SEND_SHARE));
  return { isMax, isLarge };
}
