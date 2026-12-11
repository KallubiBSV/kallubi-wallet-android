/**
 * r23 (Freigabe Kallubi 29.11. 12:48): ElectrumSV-„Standard“-Seeds (Seed-Version 01) – GLEICHE Rechnung wie Desktop wallet-derive.cjs.
 *  - Erkennung: HMAC-SHA512(Schlüssel "Seed version", normalisierte Wörter) beginnt mit 01 (standard), 100 (segwit), 101/102 (2fa)
 *  - Seed: PBKDF2-HMAC-SHA512(Wörter, "electrum" + Extra-Wort, 2048 Runden, 64 Byte), Normalisierung wie Electrum normalize_text
 *  - Adressen: BIP32 ab Wurzel m – Empfang m/0/i, Wechselgeld m/1/i (P2PKH, komprimiert)
 *  - gespeichert als Geheimnis „electrum:<wörter>“, damit jede Ableitung die Electrum-Rechnung nimmt
 * Quelle: spesmilo/electrum electrum/mnemonic.py (normalize_text, is_new_seed, mnemonic_to_seed) bzw. ElectrumSV.
 */
import { sha512 } from '@noble/hashes/sha2.js';
import { hmac } from '@noble/hashes/hmac.js';
import { pbkdf2 } from '@noble/hashes/pbkdf2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

export const ELECTRUM_PREFIX = 'electrum:';
export type ElectrumVersion = 'standard' | 'segwit' | '2fa' | null;

const CJK = '\u1100-\u11ff\u2e80-\u2fdf\u2ff0-\u2fff\u3000-\u303f\u3040-\u309f\u30a0-\u30ff\u3100-\u312f\u3130-\u318f\u3190-\u31ef\u31f0-\u31ff\u3200-\u32ff\u3300-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua960-\ua97f\uac00-\ud7af\ud7b0-\ud7ff\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef';
const CJK_GAP = new RegExp('([' + CJK + ']) (?=[' + CJK + '])', 'g');
let MARKS: RegExp;
try {
  MARKS = new RegExp('\\p{M}', 'gu');
} catch {
  // Rückfall, falls die JS-Engine keine Unicode-Eigenschaften kennt (gleiches Ergebnis für lateinische Wortlisten)
  MARKS = /[\u0300-\u036f\u0483-\u0489\u0591-\u05bd\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\u3099\u309a\ufe20-\ufe2f]/g;
}
const enc = new TextEncoder();

/** Electrum normalize_text: NFKD, klein, Kombinationszeichen weg, Leerzeichen zusammenziehen, Leerzeichen zwischen CJK-Zeichen weg. */
export function electrumNormalize(text: string): string {
  return String(text ?? '').normalize('NFKD').toLowerCase().replace(MARKS, '').trim().split(/\s+/).join(' ').replace(CJK_GAP, '$1');
}

export function electrumVersion(words: string): ElectrumVersion {
  const n = electrumNormalize(words);
  if (!n) return null;
  const h = bytesToHex(hmac(sha512, enc.encode('Seed version'), enc.encode(n)));
  if (h.startsWith('01')) return 'standard';
  if (h.startsWith('100')) return 'segwit';
  if (h.startsWith('101') || h.startsWith('102')) return '2fa';
  return null;
}

function norm(s: string): string {
  return String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}
export function isElectrumSecret(secret: string): boolean {
  return norm(secret).startsWith(ELECTRUM_PREFIX);
}
export function electrumWords(secret: string): string {
  return norm(secret).slice(ELECTRUM_PREFIX.length).trim();
}
/** Electrum-Seed (64 Byte) aus Wörtern + Extra-Wort. */
export function electrumSeed(words: string, passphrase = ''): Uint8Array {
  return pbkdf2(sha512, enc.encode(electrumNormalize(words)), enc.encode('electrum' + electrumNormalize(passphrase ?? '')), { c: 2048, dkLen: 64 });
}
/** Gültiges „electrum:“-Geheimnis (nur Standard-Seeds – SegWit/2FA gibt es bei BSV nicht). */
export function isValidElectrumSecret(secret: string): boolean {
  return isElectrumSecret(secret) && electrumVersion(electrumWords(secret)) === 'standard';
}
