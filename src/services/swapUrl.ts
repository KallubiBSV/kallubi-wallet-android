/** r4 – Adresse des Swap-Proxys (nur https). Eigene Datei, damit die Einstellungen nichts vom Tausch-Code ins Paket ziehen. */
/** Normalisiert/prüft eine Proxy-Adresse: nur https, ohne Zugangsdaten/Query/Fragment. Sonst ''. */
export function normalizeProxyUrl(u: unknown): string {
  if (typeof u !== 'string') return '';
  const t = u.trim().replace(/\/+$/, '');
  if (t.length > 200 || !/^https:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{2,5})?(\/[A-Za-z0-9._~\/-]*)?$/i.test(t)) return '';
  return t;
}
export const SWAP_BASE = normalizeProxyUrl(process.env.EXPO_PUBLIC_KALLUBI_SWAP_URL);
/**
 * r10b (Sicherheitsrunde 5, Entscheidung des Maintainers): Es gibt kein Feld und keinen Override mehr.
 * Tausch spricht ausschließlich den in den Build eingebauten Host an (SWAP_BASE).
 * Eine früher gespeicherte eigene Adresse wird ignoriert. Das zweite Argument bleibt nur,
 * damit bestehende Aufrufe/Tests weiterhin die eingebaute Basis übergeben können.
 */
export const resolveSwapBase = (_override?: string | null, base: string = SWAP_BASE) => base;
