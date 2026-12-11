/**
 * UI-Fix 2.12. (Geräte-Fund): Bedienung zählt für die Auto-Sperre überall – nicht nur innerhalb der Tabs.
 * Vorher setzten Berührungen auf „Sicherung nachholen“ (/backup) und Tippen auf einer Hardware-Tastatur
 * den Zähler NICHT zurück → die Wallet sperrte mitten in der Sicherung („Wallet hat sich geschlossen“).
 * Der WalletProvider meldet hier seinen Zähler an; Bildschirme/Felder rufen nur noteActivity().
 */
let handler: () => void = () => {};
export function setActivityHandler(fn: () => void): void { handler = fn; }
export function noteActivity(): void { try { handler(); } catch { /* nie die Eingabe stören */ } }
