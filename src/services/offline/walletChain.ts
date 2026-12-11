/**
 * Offline senden (Beta): Kette-Anschluss des gemeinsamen Controllers – nutzt die vorhandenen, geprüften
 * Abfragen und die Broadcast-Funktion der Wallet. Kein Schlüssel, kein Seed, kein React-Native-Modul.
 */
import { MAX_FEE_SATS } from '../../config/wallet';
import { broadcastTx, fetchAddressUtxos, fetchAddressesUsed, fetchBalancesBulk, fetchRawTxHex } from '../chain';
import { getNetwork } from '../network';
import { assertSameNetwork } from './net';
import { hasPendingFor, outpoint, pendingRawHex, recordPendingTx } from '../pending';
import { checkMinFee } from '../send';
import type { BroadcastInfo, ChainPort, Network } from '@/vendor/kallubi-offline/kallubi-offline';

/** Fehler mit festem Code: die Oberfläche übersetzt den Code (strings.ts e_<CODE>). */
function coded(code: string): Error {
  return Object.assign(new Error(code), { code });
}

/** Die Abfragen der Wallet laufen im aktiven Netz: der Signer muss genau dieses Netz haben (und Mainnet muss freigegeben sein). */
function sameNet(network: Network): void {
  assertSameNetwork(network, getNetwork());
}

const safe = (n: number): bigint => {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('Unerwartete Antwort vom Server');
  return BigInt(n);
};

export const walletChain: ChainPort = {
  async balances(addresses, network) {
    sameNet(network);
    const m = await fetchBalancesBulk(addresses);
    return new Map([...m].map(([a, v]) => [a, safe(v)] as const));
  },
  async utxos(address, network) {
    sameNet(network);
    return (await fetchAddressUtxos(address)).map((u) => ({ txid: u.tx_hash.toLowerCase(), vout: u.tx_pos, satoshis: safe(u.value) }));
  },
  /** K-8: Roh-Transaktion einer Münze (eigene, noch unbestätigte Kopie zuerst, sonst Datendienst). Geprüft wird im gemeinsamen Code (Hash = txid, Betrag, eigenes Skript). */
  async rawTx(txid, network) {
    sameNet(network);
    const t = String(txid).toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(t)) throw new Error('Unerwartete Antwort vom Server');
    return pendingRawHex(t) ?? (await fetchRawTxHex(t));
  },
  async used(addresses, network) {
    sameNet(network);
    const m = await fetchAddressesUsed(addresses);
    return new Set(addresses.filter((a) => (m.get(a) ?? 0) > 0 || hasPendingFor(a)));
  },
  async broadcast(rawHex: string, info: BroadcastInfo) {
    sameNet(info.network);
    // gleiche Schutzregeln wie beim normalen Senden: Gebühr nie über der Obergrenze und nie unter dem Mindestsatz
    const fee = Number(info.feeSats);
    if (!Number.isSafeInteger(fee) || fee < 0 || fee > MAX_FEE_SATS) throw coded('FEE_CAP');
    try {
      checkMinFee(rawHex.length, fee);
    } catch {
      throw coded('FEE_LOW');
    }
    const txid = await broadcastTx(rawHex);
    // wie beim normalen Senden: lokal merken, bis der Datendienst nachgezogen hat (richtiger Saldo, kein Doppelverbrauch)
    const bySource = new Map<string, string[]>();
    for (const s of info.spent) bySource.set(s.address, [...(bySource.get(s.address) ?? []), outpoint(s.txid, s.vout)]);
    const ch = info.change;
    for (const [address, spent] of bySource) {
      recordPendingTx({
        txid, rawHex, address, spent,
        change: ch && ch.address === address ? { tx_pos: ch.vout, value: Number(ch.satoshis) } : undefined,
        sentSats: Number(info.sentSats), feeSats: Number(info.feeSats),
      });
    }
    if (ch && !bySource.has(ch.address)) {
      recordPendingTx({ txid, rawHex, address: ch.address, spent: [], change: { tx_pos: ch.vout, value: Number(ch.satoshis) }, sentSats: Number(info.sentSats), feeSats: Number(info.feeSats) });
    }
    return txid;
  },
};

