/**
 * r4 (Runde 3): Fremden Anzeigetext entschärfen (QR-Label/-Nachricht, Dateinamen-Felder, Wallet-/Tresor-Namen).
 * Entfernt Steuerzeichen, Richtungs- und Nullbreiten-Zeichen (Bidi-Trick „1Abc…‮cba…“ kann Adressen/Beträge optisch vertauschen),
 * fasst Leerraum zusammen und kürzt. Reine Funktion – getestet in tests/fortress3.test.ts.
 */
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g;

export function cleanText(s: unknown, max = 80): string {
  return String(s ?? '').replace(UNSAFE, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
