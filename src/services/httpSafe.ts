/**
 * RC2 (H1/M5, 1.12.2026) – sichere Netz-Antworten, gleiche Regeln wie Desktop wallet-chain.cjs fetchText / wallet-swap.cjs readCapped:
 *  - Umleitungen auf einen ANDEREN Host werden abgelehnt („Umleitung abgelehnt“). React Native (OkHttp) folgt Umleitungen selbst
 *    und kennt `redirect: 'error'` nicht – deshalb wird zusätzlich die End-Adresse der Antwort (`res.url`) geprüft.
 *  - Antworten über der Grenze (Standard 8 MB) werden abgewiesen („Antwort zu groß“): per content-length, beim stückweisen Lesen
 *    (wenn die Umgebung einen Strom liefert) und nach dem Lesen (React Native hat keinen Strom – dort zählt die Länge danach).
 */
export const MAX_BODY_BYTES = 8 * 1024 * 1024;

/** Ursprung (Schema + Host) einer URL, klein geschrieben; '' wenn nicht lesbar. */
export function originOf(u: unknown): string {
  const m = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]+)/i.exec(String(u ?? ''));
  return m ? (m[1] as string).toLowerCase() : '';
}

/** Antwort nach Umleitung auf einen anderen Host ablehnen. Wirft 'Umleitung abgelehnt'. */
export function assertNoRedirect(url: string, res: any): void {
  if (res && res.redirected === true) throw new Error('Umleitung abgelehnt');
  const fin = originOf(res && res.url);
  const want = originOf(url);
  if (fin && want && fin !== want) throw new Error('Umleitung abgelehnt');
}

function utf8(parts: Uint8Array[], total: number): string {
  const all = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { all.set(p, o); o += p.length; }
  if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(all);
  let s = '';
  for (let i = 0; i < all.length; i++) s += String.fromCharCode(all[i] as number);
  try { return decodeURIComponent(escape(s)); } catch { return s; }
}

/** Antworttext mit Obergrenze lesen. Wirft 'Antwort zu groß'. */
export async function readTextCapped(res: any, cap: number = MAX_BODY_BYTES, onAbort?: () => void): Promise<string> {
  const cl = Number(res?.headers?.get ? res.headers.get('content-length') : NaN);
  if (Number.isFinite(cl) && cl > cap) { try { onAbort?.(); } catch { /* egal */ } throw new Error('Antwort zu groß'); }
  const body = res?.body;
  if (body && typeof body.getReader === 'function') {
    const reader = body.getReader();
    const parts: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const r = await reader.read();
      if (r.done) break;
      const v: Uint8Array = r.value instanceof Uint8Array ? r.value : new Uint8Array(r.value);
      total += v.length;
      if (total > cap) {
        try { await reader.cancel(); } catch { /* egal */ }
        try { onAbort?.(); } catch { /* egal */ }
        throw new Error('Antwort zu groß');
      }
      parts.push(v);
    }
    return utf8(parts, total);
  }
  const t = String(await res.text());
  if (t.length > cap) throw new Error('Antwort zu groß');
  return t;
}

/** JSON mit Obergrenze lesen; kaputtes JSON → 'Unerwartete Antwort vom Server' (gleich wie Desktop getJson). */
export async function readJsonCapped(res: any, cap: number = MAX_BODY_BYTES): Promise<any> {
  const cl = Number(res?.headers?.get ? res.headers.get('content-length') : NaN);
  if (Number.isFinite(cl) && cl > cap) throw new Error('Antwort zu groß');
  // Test-Attrappen ohne Text/Strom: nur json() vorhanden
  if (!(res?.body && typeof res.body.getReader === 'function') && typeof res?.text !== 'function' && typeof res?.json === 'function') return res.json();
  const t = await readTextCapped(res, cap);
  try { return JSON.parse(t); } catch { throw new Error('Unerwartete Antwort vom Server'); }
}
