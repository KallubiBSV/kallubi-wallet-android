/**
 * Ordner der Desktop-Quelle für Paritätstests: KALLUBI_DESKTOP, sonst ein Nachbarordner (öffentlich: kallubi-wallet-desktop
 * neben kallubi-wallet-android). Fehlt er, entfallen nur die Vergleichstests.
 */
import fs from 'node:fs';
import path from 'node:path';

export const DESKTOP_DIRS: string[] = [
  process.env.KALLUBI_DESKTOP ? process.env.KALLUBI_DESKTOP.replace(/\/$/, '') : '',
  path.join(__dirname, '..', '..', 'kallubi-wallet-desktop'),
  // Vollprüfung 30.11. (V-02): Arbeitsordner mit desktop/ + android/ nebeneinander (gleicher Stand) VOR dem alten Sammelordner,
  // sonst verglichen die Paritätstests Android mit einem älteren Desktop-Zweig.
  path.join(__dirname, '..', '..', 'desktop'),
  path.join(__dirname, '..', '..', '..', 'kallubi-desktop-r6'),
].filter(Boolean);

/** Erster Desktop-Ordner, der die Datei enthält (absoluter Dateipfad), sonst null. */
export function desktopFile(rel: string, needNodeModules = false): string | null {
  for (const d of DESKTOP_DIRS) {
    const f = path.join(d, rel);
    if (fs.existsSync(f) && (!needNodeModules || fs.existsSync(path.join(d, 'node_modules')))) return f;
  }
  return null;
}
