/** r4 (Runde 4): reine Pfad-Helfer für die Wechselgeld-Kette (ohne Abhängigkeiten, damit restore.ts und hdChange.ts sie beide nutzen können). */

/** Pfad-Form …/<Konto>/<0|1>/<Index> – das Konto davor ist die Basis. */
const HD_PATH = /^(m(?:\/\d+'?)*)\/[01]\/\d+$/;

/** Konto-Basis (ohne /Kette/Index) aus einem Wallet-Pfad, sonst null. */
export function hdBase(path: string): string | null {
  const m = HD_PATH.exec(String(path ?? ''));
  return m ? m[1] : null;
}

export const changePath = (base: string, i: number) => `${base}/1/${i}`;
export const receivePath = (base: string, i: number) => `${base}/0/${i}`;
