/**
 * Lokale Merkliste für gerade gesendete Transaktionen ("Saldo-nach-Senden-Fehler").
 *
 * Problem vorher: Direkt nach dem Senden kennt WhatsOnChain die neue TX evtl.
 * noch nicht. Die App sah dann die alten (schon ausgegebenen) UTXOs als frei an,
 * zeigte ein falsches Guthaben und ein zweites Senden scheiterte.
 *
 * Jetzt: Nach erfolgreichem Broadcast merkt sich die App (nur im Speicher,
 * nichts wird gesendet oder gespeichert) welche UTXOs verbraucht wurden und
 * welches Wechselgeld entstanden ist – bis WhatsOnChain nachgezogen hat.
 */
import { PENDING_SPENT_TTL_MS } from '../config/wallet';
import type { Utxo } from './chain';

export type PendingTx = {
  txid: string;
  rawHex: string;
  address: string;
  spent: string[]; // "txid:vout"
  change?: { tx_pos: number; value: number };
  /** r2: für den Verlauf, solange der Server die TX noch nicht kennt */
  sentSats?: number;
  feeSats?: number;
  createdAt: number;
};

const pending: PendingTx[] = [];

export const outpoint = (txid: string, vout: number) => `${txid.toLowerCase()}:${vout}`;

export function recordPendingTx(p: Omit<PendingTx, 'createdAt'> & { createdAt?: number }) {
  pending.push({ ...p, txid: p.txid.toLowerCase(), createdAt: p.createdAt ?? Date.now() });
}

/** Roh-Hex einer eigenen, noch unbestätigten TX (für Wechselgeld als Eingang). */
export function pendingRawHex(txid: string): string | undefined {
  return pending.find((p) => p.txid === txid.toLowerCase())?.rawHex;
}

/** r2: eigene, gerade gesendete TX für den Verlauf (neueste zuerst). */
export function pendingForAddress(address: string): PendingTx[] {
  return pending.filter((p) => p.address === address).slice().reverse();
}

/** r4 (Runde 4): eigene, gerade gesendete TX für den Verlauf über MEHRERE eigene Adressen (Empfang + Wechselgeld), ohne Doppelte (je Adresse ein Eintrag). */
export function pendingForAddresses(addresses: Iterable<string>): PendingTx[] {
  const own = new Set(addresses);
  const at = new Map<string, number>();
  const out: PendingTx[] = [];
  for (const p of pending.slice().reverse()) {
    if (!own.has(p.address)) continue;
    const k = at.get(p.txid);
    if (k == null) {
      at.set(p.txid, out.length);
      out.push(p);
    } else if (p.change && !out[k].change) out[k] = p; // der Eintrag mit dem Wechselgeld gewinnt (für die Anzeige)
  }
  return out;
}

/** r4 (Runde 4): gibt es für diese Adresse noch einen offenen lokalen Eintrag (verbrauchte Coins / eigenes Wechselgeld, das der Server evtl. noch nicht kennt)? */
export function hasPendingFor(address: string, now = Date.now()): boolean {
  for (let i = pending.length - 1; i >= 0; i--) {
    if (now - pending[i].createdAt > PENDING_SPENT_TTL_MS) pending.splice(i, 1);
  }
  return pending.some((p) => p.address === address);
}

export const pendingCount = () => pending.length;

export function clearPending() {
  pending.length = 0;
}

/**
 * Korrigiert die UTXO-Liste vom Server:
 *  1. entfernt UTXOs mit isSpentInMempoolTx
 *  2. entfernt lokal ausgegebene UTXOs
 *  3. fügt eigenes Wechselgeld hinzu, solange der Server es noch nicht kennt
 * Einträge, die der Server inzwischen vollständig kennt, werden vergessen.
 */
export function applyPendingToUtxos(address: string, serverUtxos: Utxo[], now = Date.now()): Utxo[] {
  // abgelaufene vergessen
  for (let i = pending.length - 1; i >= 0; i--) {
    if (now - pending[i].createdAt > PENDING_SPENT_TTL_MS) pending.splice(i, 1);
  }
  const serverSet = new Set(serverUtxos.map((u) => outpoint(u.tx_hash, u.tx_pos)));
  const serverSpentFlag = new Set(serverUtxos.filter((u) => u.isSpentInMempoolTx).map((u) => outpoint(u.tx_hash, u.tx_pos)));

  const mine = pending.filter((p) => p.address === address);
  const spentLocal = new Set<string>();
  const extra: Utxo[] = [];
  for (const p of mine) {
    p.spent.forEach((o) => spentLocal.add(o));
    if (p.change) {
      const o = outpoint(p.txid, p.change.tx_pos);
      if (!serverSet.has(o)) extra.push({ tx_hash: p.txid, tx_pos: p.change.tx_pos, value: p.change.value, height: 0, status: 'pending-local' });
    }
  }
  // Server hat aufgeholt? (keiner der verbrauchten UTXOs mehr als "frei" gelistet, Wechselgeld sichtbar)
  for (let i = pending.length - 1; i >= 0; i--) {
    const p = pending[i];
    if (p.address !== address) continue;
    const spentStillFree = p.spent.some((o) => serverSet.has(o) && !serverSpentFlag.has(o));
    const changeVisible = !p.change || serverSet.has(outpoint(p.txid, p.change.tx_pos));
    if (!spentStillFree && changeVisible) pending.splice(i, 1);
  }

  const result: Utxo[] = [];
  for (const u of serverUtxos) {
    const o = outpoint(u.tx_hash, u.tx_pos);
    if (u.isSpentInMempoolTx) continue;
    if (spentLocal.has(o)) continue;
    result.push(u);
  }
  for (const e of extra) if (!spentLocal.has(outpoint(e.tx_hash, e.tx_pos))) result.push(e);
  return result;
}
