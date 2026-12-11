/**
 * r2: Empfänger-Vorschlag zwischen Seiten (Adressbuch → Senden) NUR im Speicher.
 * Bewusst KEIN URL-Parameter: so kann ein fremder Deep-Link (kallubibsvwallet://…)
 * keine Adresse in das Senden-Formular schmuggeln.
 */
let draftTo: string | null = null;
export function setDraftRecipient(a: string | null) {
  draftTo = a;
}
export function takeDraftRecipient(): string | null {
  const a = draftTo;
  draftTo = null;
  return a;
}
