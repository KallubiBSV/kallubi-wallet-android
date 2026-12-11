/**
 * r3 – Netzwerk (Mainnet / Testnet), wie Desktop-Wallet (wallet-config.cjs netKey / WOC_API).
 * Das aktive Netz ist ein einziger Wert; Adress-Ableitung, Adress-Prüfung und Datendienst-Adresse lesen ihn.
 * Wallets sind fest an EIN Netz gebunden (StoredWallet.network), die Liste zeigt nur Wallets des aktiven Netzes.
 */
import { Utils } from '@bsv/sdk';

export type Net = 'main' | 'test';

let active: Net = 'main';

export const getNetwork = (): Net => active;
export function setActiveNetwork(n: Net): void {
  active = n === 'test' ? 'test' : 'main';
}
export const isTestnet = (n: Net = active) => n === 'test';
export const netKey = (n: unknown): Net => (n === 'test' || n === 'testnet' ? 'test' : 'main');
/** Name für @bsv/sdk toAddress(). */
export const sdkNetName = (n: Net = active): 'mainnet' | 'testnet' => (n === 'test' ? 'testnet' : 'mainnet');
export const addressPrefix = (n: Net = active) => (n === 'test' ? 0x6f : 0x00);

/** Basis-Adresse des Datendienstes für das Netz (nicht sichtbar in der App-Oberfläche). */
export function dataApiBase(n: Net = active): string {
  return n === 'test' ? 'https://api.whatsonchain.com/v1/bsv/test' : 'https://api.whatsonchain.com/v1/bsv/main';
}

/** Link zur Transaktion im Browser. Mainnet: Kallubi Explorer. Testnet: öffentlicher Test-Explorer. */
export function txExplorerUrl(txid: string, n: Net = active): string {
  // r10: die txid kommt vom Datendienst – nur 64 Hex-Zeichen werden in die Adresse übernommen (kein Pfad-/Parameter-Einschleusen)
  const id = /^[0-9a-fA-F]{64}$/.test(String(txid ?? '')) ? String(txid).toLowerCase() : '';
  if (n === 'test') return id ? `https://test.whatsonchain.com/tx/${id}` : 'https://test.whatsonchain.com/';
  return id ? `https://kallubi-bsv-explorer.de/?tx=${id}` : 'https://kallubi-bsv-explorer.de/';
}

/** Streng: Base58Check, 20-Byte-Hash, Prefix passend zum Netz (P2PKH). */
export function isValidAddressFor(a: string, n: Net = active): boolean {
  try {
    const r = Utils.fromBase58Check(String(a ?? '').trim());
    const prefix = Array.isArray(r.prefix) ? r.prefix[0] : Number(r.prefix);
    if (!r.data || r.data.length !== 20) return false;
    return prefix === addressPrefix(n);
  } catch {
    return false;
  }
}
/** Welches Netz hat diese Adresse? null, wenn ungültig. */
export function addressNetwork(a: string): Net | null {
  if (isValidAddressFor(a, 'main')) return 'main';
  if (isValidAddressFor(a, 'test')) return 'test';
  return null;
}

/** Netz einer gespeicherten Wallet (alte Wallets ohne Feld = Mainnet). */
export const walletNet = (w: { network?: Net }): Net => (w.network === 'test' ? 'test' : 'main');
/** Nur die Wallets eines Netzes. */
export const walletsForNet = <T extends { network?: Net }>(list: T[], net: Net): T[] => list.filter((w) => walletNet(w) === net);
