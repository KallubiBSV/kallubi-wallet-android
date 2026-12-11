/**
 * r2: Kopieren mit automatischem Leeren der Zwischenablage.
 * Nach CLIPBOARD_CLEAR_MS wird die Zwischenablage geleert – aber nur, wenn dort noch
 * genau unser Text steht (sonst würden wir etwas löschen, das der Nutzer später kopiert hat).
 * Seeds und Schlüssel werden in der App NIE kopiert.
 */
import * as Clipboard from 'expo-clipboard';
import { CLIPBOARD_CLEAR_MS } from '../config/wallet';

let timer: ReturnType<typeof setTimeout> | null = null;
let pending: string | null = null;

export async function copyWithAutoClear(text: string, ms = CLIPBOARD_CLEAR_MS): Promise<void> {
  await Clipboard.setStringAsync(text);
  pending = text;
  if (timer) clearTimeout(timer);
  timer = setTimeout(async () => {
    timer = null;
    pending = null;
    try {
      const now = await Clipboard.getStringAsync();
      if (now === text) await Clipboard.setStringAsync('');
    } catch {
      /* Zugriff verweigert (z. B. App im Hintergrund) – nichts tun */
    }
  }, ms);
}

/** r4: Beim Sperren/Abmelden sofort leeren (falls noch unser Text drin steht), statt auf den Timer zu warten. */
export async function flushClipboard(): Promise<void> {
  const text = pending;
  pending = null;
  if (timer) { clearTimeout(timer); timer = null; }
  if (text == null) return;
  try {
    const now = await Clipboard.getStringAsync();
    if (now === text) await Clipboard.setStringAsync('');
  } catch { /* ignorieren */ }
}

/**
 * r10 (Sicherheitsrunde 5): Wer Seed-Wörter oder einen Schlüssel zum Importieren einfügt, lässt sie sonst in der Zwischenablage liegen.
 * Nach erfolgreichem Import leeren – aber NUR, wenn dort wirklich ein Geheimnis steht (sonst bleibt eine andere Kopie unberührt).
 * `isSecret` kommt von außen (reine Funktion, testbar). Gibt true zurück, wenn geleert wurde.
 */
export async function clearClipboardIfSecret(isSecret: (text: string) => boolean): Promise<boolean> {
  try {
    const now = await Clipboard.getStringAsync();
    if (now && isSecret(now)) { await Clipboard.setStringAsync(''); return true; }
  } catch { /* Zugriff verweigert – nichts tun */ }
  return false;
}
