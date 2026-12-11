/**
 * 2.12.2026: Anfrage für den PC-Signer „kallubi-sign offline sign <Datei>“ als Textdatei – ein QR-Teil pro Zeile.
 * Gleiches Format wie die Desktop-Wallet (main.js „offline:saveRequest“). Nur öffentliche Daten (Protokoll-Teile in Base45).
 */
export function requestFileBase(requestIdHex: string): string {
  if (!/^[0-9a-f]{32}$/.test(requestIdHex)) throw new Error('requestId');
  return `kallubi-anfrage-${requestIdHex.slice(0, 8)}`;
}

export function requestFileBody(frames: readonly string[], requestIdHex: string): string {
  if (!frames.length || frames.some((f) => !/^[0-9A-Z $%*+\-./:]{10,2000}$/.test(f))) throw new Error('frames');
  const base = requestFileBase(requestIdHex);
  return `# Kallubi Wallet – Anfrage für den PC-Signer (nur öffentliche Daten). Öffnen mit: kallubi-sign offline sign ${base}.txt\n${frames.join('\n')}\n`;
}
