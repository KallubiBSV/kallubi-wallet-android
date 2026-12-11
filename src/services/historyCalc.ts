/**
 * r2: Verlauf – Beträge sauber trennen (Bug "Senden erscheint nicht klar als Ausgang").
 *  - gesendet (an andere) = Summe der Ausgänge an FREMDE Adressen
 *  - Wechselgeld          = Ausgänge an die eigene Adresse
 *  - Gebühr               = Summe aller Eingänge − Summe aller Ausgänge (nur wenn alle Eingänge bekannt)
 *  - Richtung: eigene Eingänge vorhanden → Ausgang (oder "an mich selbst"), sonst Eingang
 * Reine Funktion (kein Netz) – getestet in tests/history.test.ts.
 */
export type TxOut = { value?: number | string; scriptPubKey?: { addresses?: string[] } };
export type TxIn = { txid?: string; vout?: number; prevout?: TxOut; coinbase?: string };
export type TxDetails = { txid?: string; time?: number; vin?: TxIn[]; vout?: TxOut[] };

export type TxClass = {
  direction: 'in' | 'out' | 'self' | 'unknown';
  /** Eingang: erhaltener Betrag · Ausgang: an andere gesendet · selbst: 0 */
  valueSats: number;
  feeSats?: number;
  changeSats?: number;
  /** false = mindestens ein Eingang unbekannt (Gebühr nicht berechenbar) */
  complete: boolean;
};

const sat = (v: unknown) => Math.round(Number(v ?? 0) * 1e8);
const addrs = (o?: TxOut) => (Array.isArray(o?.scriptPubKey?.addresses) ? o!.scriptPubKey!.addresses!.map(String) : []);

/** prevLookup(txid, vout) liefert den Vorgänger-Ausgang, falls bekannt. */
export function classifyTx(tx: TxDetails, address: string | Iterable<string>, prevLookup: (txid: string, vout: number) => TxOut | undefined): TxClass {
  // r4 (Runde 4): „meine Adressen“ = Empfangsadresse UND Wechselgeld-Adressen der Wallet (eine Adresse oder mehrere)
  const mine = new Set<string>(typeof address === 'string' ? [address] : address);
  const isMine = (o?: TxOut) => addrs(o).some((a) => mine.has(a));
  let toMe = 0;
  let toOthers = 0;
  let outTotal = 0;
  for (const o of tx.vout ?? []) {
    const v = sat(o.value);
    outTotal += v;
    if (isMine(o)) toMe += v;
    else toOthers += v;
  }
  let fromMe = 0;
  let inTotal = 0;
  let complete = true;
  for (const i of tx.vin ?? []) {
    if (i.coinbase) { complete = false; continue; }
    const prev = i.prevout ?? (i.txid != null && i.vout != null ? prevLookup(String(i.txid).toLowerCase(), Number(i.vout)) : undefined);
    if (!prev) { complete = false; continue; }
    const v = sat(prev.value);
    inTotal += v;
    if (isMine(prev)) fromMe += v;
  }
  const fee = complete && inTotal >= outTotal ? inTotal - outTotal : undefined;
  if (fromMe > 0) {
    if (toOthers === 0) return { direction: 'self', valueSats: 0, feeSats: fee, changeSats: toMe, complete };
    return { direction: 'out', valueSats: toOthers, feeSats: fee, changeSats: toMe, complete };
  }
  if (!complete && toMe > 0) {
    // Eingänge unbekannt: könnte auch ein eigener Ausgang mit Wechselgeld sein → nicht als Eingang raten
    return { direction: 'unknown', valueSats: toMe, complete };
  }
  if (toMe > 0) return { direction: 'in', valueSats: toMe, feeSats: fee, complete };
  return { direction: 'unknown', valueSats: 0, complete };
}
