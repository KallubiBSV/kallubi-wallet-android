/**
 * RC2 (N2/N3, 1.12.2026): Was ist mit einer Empfänger-Adresse? Für verständliche Meldungen – nie zum Senden.
 * 1:1 dieselben Regeln wie Desktop ui-helpers.js foreignCoin / addressProblem / addressErrorCode (Paritätstest tests/rc2-2026-12-01.test.ts).
 */
import { Hash } from '@bsv/sdk';

const ALPHA = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58decode(s: string): Uint8Array | null {
  const bytes: number[] = [];
  for (let i = 0; i < s.length; i++) {
    let carry = ALPHA.indexOf(s[i] as string);
    if (carry < 0) return null;
    for (let j = 0; j < bytes.length; j++) { carry += (bytes[j] as number) * 58; bytes[j] = carry & 255; carry >>= 8; }
    while (carry > 0) { bytes.push(carry & 255); carry >>= 8; }
  }
  for (let i = 0; i < s.length && s[i] === '1'; i++) bytes.push(0);
  return new Uint8Array(bytes.reverse());
}
function sha256d(b: Uint8Array): number[] {
  return Hash.sha256(Hash.sha256(Array.from(b))) as number[];
}
/** Base58Check-Version (erstes Byte) einer 25-Byte-Adresse mit gültiger Prüfsumme, sonst null. */
function b58ver(a: string): number | null {
  if (a.length < 26 || a.length > 35) return null;
  const body = b58decode(a);
  if (!body || body.length !== 25) return null;
  const chk = sha256d(body.slice(0, 21));
  if (chk[0] !== body[21] || chk[1] !== body[22] || chk[2] !== body[23] || chk[3] !== body[24]) return null;
  return body[0] as number;
}
/** P2PKH mit Prüfsumme + Netz (gleiche Regel wie Desktop ui-helpers isValidAddress). */
export function isP2pkhFor(addr: unknown, network: 'main' | 'test'): boolean {
  const a = String(addr ?? '').trim();
  if (a.length < 26 || a.length > 35) return false;
  const v = b58ver(a);
  return v === (network === 'main' ? 0x00 : 0x6f);
}

export type ForeignCoin = 'P2SH' | 'BTC' | 'BCH' | 'ETH' | 'LTC' | 'DOGE' | 'TRX';
export function foreignCoin(addr: unknown): ForeignCoin | null {
  const a = String(addr ?? '').trim();
  if (!a || a.length > 120) return null;
  if (/^(bitcoincash|bchtest|bchreg):[02-9ac-hj-np-z]{20,}$/i.test(a)) return 'BCH';
  if (/^(bc1|tb1|bcrt1)[02-9ac-hj-np-z]{8,87}$/i.test(a)) return 'BTC';
  if (/^(ltc1|tltc1)[02-9ac-hj-np-z]{8,87}$/i.test(a)) return 'LTC';
  if (/^[qp][02-9ac-hj-np-z]{41}$/.test(a)) return 'BCH';
  if (/^0x[0-9a-fA-F]{40}$/.test(a)) return 'ETH';
  const v = /^[1-9A-HJ-NP-Za-km-z]+$/.test(a) ? b58ver(a) : null;
  if (v === 0x05 || v === 0xc4) return 'P2SH';
  if (v === 0x30 || v === 0x32) return 'LTC';
  if (v === 0x1e) return 'DOGE';
  if (v === 0x41) return 'TRX';
  return null;
}
export const COIN_LABEL: Record<Exclude<ForeignCoin, 'P2SH'>, string> = {
  BTC: 'Bitcoin (BTC)', BCH: 'Bitcoin Cash (BCH)', ETH: 'Ethereum (ETH/USDT)', LTC: 'Litecoin (LTC)', DOGE: 'Dogecoin (DOGE)', TRX: 'Tron (TRX/USDT)',
};
export type AddressProblem = { code: 'missing' | 'otherNet' | 'p2sh' | 'bad' } | { code: 'foreign'; coin: ForeignCoin; label: string };
export function addressProblem(addr: unknown, network: 'main' | 'test'): AddressProblem | null {
  const a = String(addr ?? '').trim();
  if (!a) return { code: 'missing' };
  if (isP2pkhFor(a, network)) return null;
  if (isP2pkhFor(a, network === 'main' ? 'test' : 'main')) return { code: 'otherNet' };
  const c = foreignCoin(a);
  if (c === 'P2SH') return { code: 'p2sh' };
  if (c) return { code: 'foreign', coin: c, label: COIN_LABEL[c] };
  return { code: 'bad' };
}
/** Fehler-Kennung für die Logik (übersetzt in i18n/errors.ts), null = keine besondere Meldung. */
export function addressErrorCode(addr: unknown, network: 'main' | 'test'): string | null {
  const p = addressProblem(addr, network);
  if (!p) return null;
  if (p.code === 'missing') return 'ADDR_MISSING';
  if (p.code === 'p2sh') return 'ADDR_P2SH';
  if (p.code === 'foreign') return 'ADDR_FOREIGN: ' + p.label;
  return null;
}
