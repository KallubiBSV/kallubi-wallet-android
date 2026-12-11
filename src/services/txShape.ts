import { Transaction } from '@bsv/sdk';

/**
 * Launch-Fix 8.12.2026 (Befund A, wie Desktop wallet-txhex.cjs): Roh-TX vor dem Lesen streng prüfen.
 * Jede Längenangabe muss in die Daten passen, am Ende darf NICHTS übrig sein (angehängte oder abgeschnittene Bytes → Fehler).
 * Der TX-Leser von @bsv/sdk prüft das nicht selbst und gibt beim Zurückschreiben die Original-Bytes samt Anhang zurück.
 */
const MAX_RAW_HEX = 16 * 1024 * 1024;

export function assertTxShape(hex: unknown): number {
  const s = typeof hex === 'string' ? hex.trim() : '';
  if (!s || s.length > MAX_RAW_HEX || s.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(s)) throw new Error('Roh-TX ungültig');
  const n = s.length / 2;
  let p = 0;
  const need = (k: number) => {
    if (!(k >= 0) || p + k > n) throw new Error('Roh-TX ungültig (Länge)');
    p += k;
  };
  const byte = () => {
    need(1);
    return parseInt(s.substr((p - 1) * 2, 2), 16);
  };
  const varint = () => {
    const b = byte();
    if (b < 0xfd) return b;
    const len = b === 0xfd ? 2 : b === 0xfe ? 4 : 8;
    need(len);
    let v = 0;
    for (let i = len - 1; i >= 0; i--) v = v * 256 + parseInt(s.substr((p - len + i) * 2, 2), 16);
    if (!Number.isSafeInteger(v)) throw new Error('Roh-TX ungültig (Länge)');
    return v;
  };
  need(4); // Version
  const vin = varint();
  if (vin * 41 > n - p) throw new Error('Roh-TX ungültig (Eingänge)');
  for (let i = 0; i < vin; i++) {
    need(36);
    need(varint());
    need(4);
  }
  const vout = varint();
  if (vout * 9 > n - p) throw new Error('Roh-TX ungültig (Ausgänge)');
  for (let i = 0; i < vout; i++) {
    need(8);
    need(varint());
  }
  need(4); // nLockTime
  if (p !== n) throw new Error('Roh-TX ungültig (Restdaten)');
  return n;
}

/** Roh-TX ohne txid-Vergleich lesen (eigene, gerade gebaute): erst Aufbau prüfen, dann SDK. Wie Desktop txFromCheckedHex. */
export function txFromCheckedHex(hex: unknown): Transaction {
  assertTxShape(hex);
  return Transaction.fromHex(String(hex).trim());
}
