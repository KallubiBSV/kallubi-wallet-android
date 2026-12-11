/**
 * r4 – Zahlungsanfrage per QR (BIP21-Stil): bitcoin:<Adresse>?amount=<BSV>&label=<Name>&message=<Text>
 * amount ist – wie bei BIP21 – in der Haupteinheit (BSV) mit höchstens 8 Nachkommastellen.
 * Beim Lesen werden auch bitcoin-sv:/bitcoinsv:/bsv: akzeptiert. Unbekannte Pflicht-Parameter (req-…) → ablehnen.
 */
export type PaymentRequest = { address: string; amountSats?: number; label?: string; message?: string };

import { cleanText } from './textClean';

const SCHEMES = ['bitcoin', 'bitcoin-sv', 'bitcoinsv', 'bsv'];
const MAX_TEXT = 80;

export function satsToAmountParam(sats: number): string {
  if (!Number.isSafeInteger(sats) || sats <= 0) throw new Error('Ungültiger Betrag');
  const whole = Math.floor(sats / 1e8);
  const frac = String(sats % 1e8).padStart(8, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : String(whole);
}

export function amountParamToSats(v: string): number {
  if (!/^\d{1,9}(\.\d{1,8})?$/.test(v)) throw new Error('Ungültiger Betrag');
  const [w, f = ''] = v.split('.');
  const sats = Number(w) * 1e8 + Number((f + '00000000').slice(0, 8));
  if (!Number.isSafeInteger(sats) || sats <= 0 || sats > 2_100_000_000_000_000) throw new Error('Ungültiger Betrag'); // R7: höchstens 21 Mio. BSV (wie Desktop)
  return sats;
}

const clean = (s: string) => cleanText(s, MAX_TEXT);

function enc(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

export function buildPaymentUri(req: PaymentRequest): string {
  if (!req.address) throw new Error('Ungültige Adresse');
  const q: string[] = [];
  if (req.amountSats != null) q.push('amount=' + satsToAmountParam(req.amountSats));
  if (req.label && clean(req.label)) q.push('label=' + enc(clean(req.label)));
  if (req.message && clean(req.message)) q.push('message=' + enc(clean(req.message)));
  return 'bitcoin:' + req.address + (q.length ? '?' + q.join('&') : '');
}

/** Liest einen Zahlungs-QR. Reine Adresse (ohne Schema) geht auch. Wirft bei kaputtem Betrag / req-Parametern. */
export const MAX_QR_CHARS = 1000;
export function parsePaymentUri(raw: string): PaymentRequest {
  const s = String(raw ?? '').trim();
  if (s.length > MAX_QR_CHARS) throw new Error('Ungültige Adresse');
  const m = /^([a-z][a-z0-9+.-]*):(.*)$/i.exec(s);
  let rest = s;
  if (m) {
    if (!SCHEMES.includes(m[1].toLowerCase())) throw new Error('Ungültige Adresse');
    rest = m[2].replace(/^\/\//, '');
  }
  const qi = rest.indexOf('?');
  const address = (qi === -1 ? rest : rest.slice(0, qi)).trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{25,40}$/.test(address)) throw new Error('Ungültige Adresse');
  const out: PaymentRequest = { address };
  if (qi === -1) return out;
  const seen = new Set<string>();
  for (const part of rest.slice(qi + 1).split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const k = (eq === -1 ? part : part.slice(0, eq)).toLowerCase();
    let v = eq === -1 ? '' : part.slice(eq + 1);
    try { v = decodeURIComponent(v.replace(/\+/g, ' ')); } catch { throw new Error('Ungültige Adresse'); }
    // r4 (Runde 3): doppelte Parameter (z. B. zwei „amount“) sind mehrdeutig → ablehnen statt „der letzte gewinnt“
    if (seen.has(k)) throw new Error('Ungültige Adresse');
    seen.add(k);
    if (k.startsWith('req-')) throw new Error('QR enthält eine nicht unterstützte Pflicht-Angabe');
    if (k === 'amount') out.amountSats = amountParamToSats(v);
    else if (k === 'label') out.label = clean(v);
    else if (k === 'message') out.message = clean(v);
  }
  return out;
}

/**
 * Scan-Ergebnis STRENG lesen: der GANZE QR-Inhalt muss eine Adresse oder eine gültige Zahlungsanfrage sein.
 * Früher suchte ein Rückfall irgendeine Adresse im Text („Pay 1Abc… not 1Xyz…“, req-Parameter, kaputter Betrag) – das ist weg.
 * isValidAddress prüft Prüfsumme + Netz.
 */
export function parseScanData(data: string, isValidAddress: (a: string) => boolean): PaymentRequest {
  const pr = parsePaymentUri(data);
  if (!isValidAddress(pr.address)) throw new Error('Ungültige Adresse');
  return pr;
}
