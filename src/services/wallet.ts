import { HD, Mnemonic, PrivateKey, Utils } from '@bsv/sdk';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { Net, getNetwork, sdkNetName } from './network';
import { electrumSeed, electrumWords, isElectrumSecret, isValidElectrumSecret } from './electrum';

export const DEFAULT_PATH = "m/44'/0'/0'/0/0";
export const ROCKWALLET_PATH = "m/0'/0/0";

export const PATH_PRESETS = [
  { id: 'centi', label: 'Centi (BSV)', path: "m/44'/0'/0'/0/0" },
  { id: 'rock', label: 'RockWallet', path: "m/0'/0/0" },
  { id: 'centbee', label: 'Centbee', path: "m/44'/0/0/0" },
  { id: 'ellipal', label: 'Ellipal', path: "m/44'/236'/0'/0/0" },
  { id: 'electrum', label: 'ElectrumSV', path: "m/44'/0'/0'/0/0" },
  { id: 'electrum236', label: 'ElectrumSV coin 236', path: "m/44'/236'/0'/0/0" },
  { id: 'moneybutton', label: 'MoneyButton', path: "m/44'/0'/0'/0/0" },
  { id: 'exodus', label: 'Exodus', path: "m/44'/236'/0'/0/0" },
  { id: 'handcash', label: 'HandCash 1.x', path: "m/0'" },
  { id: 'simply', label: 'simply.cash', path: "m/44'/145'/0'/0/0" },
  { id: 'relayx', label: 'RelayX', path: "m/44'/236'/0'/0/0" },
  { id: 'kallubi', label: 'Kallubi (original)', path: 'kallubi' },
] as const;

export const SCAN_PATHS = [
  "m/44'/0'/0'/0/0","m/44'/0'/0'/0/1","m/44'/0'/0'/0/2","m/44'/0'/0'/0/3","m/44'/0'/0'/0/4",
  "m/44'/0'/0'/0/5","m/44'/0'/0'/0/6","m/44'/0'/0'/0/7","m/44'/0'/0'/0/8","m/44'/0'/0'/0/9",
  "m/44'/0'/0'/0/10","m/44'/0'/0'/0/11","m/44'/0'/0'/0/12","m/44'/0'/0'/0/13","m/44'/0'/0'/0/14",
  "m/44'/0'/0'/0/15","m/44'/0'/0'/0/16","m/44'/0'/0'/0/17","m/44'/0'/0'/0/18","m/44'/0'/0'/0/19",
  "m/44'/0'/0'/0/20","m/44'/0'/0'/0/21","m/44'/0'/0'/0/22","m/44'/0'/0'/0/23","m/44'/0'/0'/0/24",
  "m/44'/0'/0'/0/25","m/44'/0'/0'/0/26","m/44'/0'/0'/0/27","m/44'/0'/0'/0/28","m/44'/0'/0'/0/29",
  "m/44'/236'/0'/0/0","m/44'/236'/0'/0/1","m/44'/236'/0'/0/2","m/44'/236'/0'/0/3","m/44'/236'/0'/0/4","m/44'/236'/0'/0/5",
  "m/44'/0'/0'/0'/0'","m/44'/0'/0'","m/44'/236'/0'","m/0'/0'/0'",
  "m/0'/0/0","m/0'/0/1","m/0'",
  "m/44'/0/0/0","m/44'/145'/0'/0/0","m/44'/145'/0'/0/1",
  "m/44'/0'/1'/0/0","m/44'/0'/0'/1/0",
  'kallubi',
];

/**
 * Neue Seed-Phrase erzeugen.
 * Nutzt ausschließlich den sicheren Zufallsgenerator des Systems
 * (crypto.getRandomValues, unter Android via react-native-get-random-values).
 * Gibt es keinen sicheren Zufall, wird ein Fehler geworfen – es gibt
 * KEINEN unsicheren Ersatz (früher: Math.random).
 */
export function createMnemonic(words: 12 | 24 = 12): string {
  const strength = words === 24 ? 256 : 128;
  const m = Mnemonic.fromRandom(strength);
  const result = m.toString();
  if (result.split(' ').length !== words || !validateMnemonic(result)) {
    throw new Error('Seed-Erzeugung fehlgeschlagen – bitte erneut versuchen');
  }
  return result;
}

/** Seed-Wörter vereinheitlichen (Kleinbuchstaben, einfache Leerzeichen). */
export function normalizeMnemonic(words: string): string {
  return String(words ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function validateMnemonic(words: string): boolean {
  try {
    const n = normalizeMnemonic(words);
    if (![12, 15, 18, 21, 24].includes(n.split(' ').length)) return false;
    Mnemonic.fromString(n);
    return true;
  } catch {
    return false;
  }
}

/**
 * r23: Gültiges GESPEICHERTES Geheimnis – BIP39-Seed oder „electrum:“ + ElectrumSV-Standard-Seed (wie Desktop isValidSecret).
 * Neue Wallets und Eingabefelder bleiben bei validateMnemonic (nur BIP39).
 */
export function isValidSecret(secret: string): boolean {
  return isElectrumSecret(secret) ? isValidElectrumSecret(secret) : validateMnemonic(secret);
}

/** Seed (64 Byte) als Uint8Array: BIP39 (Salz „mnemonic“) oder – bei „electrum:“ – Electrum-Standard (Salz „electrum“). */
export function seedBytes(mnemonic: string, passphrase = ''): Uint8Array {
  if (isElectrumSecret(mnemonic)) {
    if (!isValidElectrumSecret(mnemonic)) throw new Error('Invalid mnemonic');
    return electrumSeed(electrumWords(mnemonic), passphrase ?? '');
  }
  const m = Mnemonic.fromString(normalizeMnemonic(mnemonic));
  return Uint8Array.from(m.toSeed(passphrase ?? ''));
}

/**
 * Privaten Schlüssel für Seed + Pfad ableiten.
 * - 'wif'     : der "mnemonic" ist ein WIF- oder 64-hex-Schlüssel
 * - 'kallubi' : alte Kallubi-Ableitung = sha256(BIP39-Seed) – identisch zur Desktop-Wallet
 * - sonst     : BIP32-Pfad, z. B. m/44'/0'/0'/0/0
 */
export function derivePrivateKey(mnemonic: string, path = DEFAULT_PATH, passphrase = ''): PrivateKey {
  if (path === 'wif') {
    const raw = String(mnemonic ?? '').trim();
    return /^[0-9a-fA-F]{64}$/.test(raw) ? PrivateKey.fromHex(raw) : PrivateKey.fromWif(raw);
  }
  const seed = seedBytes(mnemonic, passphrase);
  if (!path || path === 'kallubi') {
    // FIX: sha256 braucht ein Uint8Array (vorher number[] -> Absturz/Fehler)
    const hash = sha256(Uint8Array.from(seed));
    return PrivateKey.fromHex(bytesToHex(hash));
  }
  const child = HD.fromSeed(Array.from(seed)).derive(path);
  if (!child.privKey) throw new Error('Path liefert keinen Private Key: ' + path);
  return child.privKey as PrivateKey;
}

/**
 * r4 (Runde 13, wie Desktop parsePrivKey): Bei einem WIF-Schlüssel das Netz-Versionsbyte prüfen (0x80 Mainnet / 0xef Testnet).
 * @bsv/sdk fromWif prüft das Byte nicht – ohne diese Prüfung ließe sich ein Testnet-Schlüssel als Mainnet-Wallet importieren (und umgekehrt).
 * 64-stelliges Hex hat kein Netz-Byte und bleibt erlaubt. Eigene Sicherungsdateien (importFile.ts) laufen NICHT hierüber (dort ist das Byte immer 0x80).
 * Fehler: 'WIF_NETWORK: main|test|unknown' (Text in i18n/errors.ts, identisch zum Desktop).
 */
export function assertWifNetwork(raw: string, net: Net): void {
  const t = String(raw ?? '').trim().replace(/\s+/g, '');
  if (/^[0-9a-fA-F]{64}$/.test(t)) return;
  const want = net === 'test' ? 0xef : 0x80;
  let got = -1;
  try {
    const r = Utils.fromBase58Check(t);
    got = Array.isArray(r.prefix) ? Number(r.prefix[0]) : Number(r.prefix);
  } catch { /* got bleibt -1 → unknown */ }
  if (got !== want) throw new Error('WIF_NETWORK: ' + (got === 0x80 ? 'main' : got === 0xef ? 'test' : 'unknown'));
}

/** Adresse für das aktive Netz (Standard: Mainnet) – oder explizit für `net`. */
export function deriveAddress(mnemonic: string, path = DEFAULT_PATH, passphrase = '', net: Net = getNetwork()): string {
  return derivePrivateKey(mnemonic, path, passphrase).toPublicKey().toAddress(sdkNetName(net));
}

export function hdPaths(preset: string, gap = 20): string[] {
  if (preset === 'rock') {
    const out: string[] = [];
    for (let i = 0; i < gap; i++) out.push(`m/0'/0/${i}`, `m/0'/1/${i}`);
    return out;
  }
  if (preset === 'centbee') return Array.from({ length: gap }, (_, i) => `m/44'/0/0/${i}`);
  if (preset === 'electrum236' || preset === 'ellipal' || preset === 'exodus' || preset === 'relayx') {
    return Array.from({ length: gap }, (_, i) => `m/44'/236'/0'/0/${i}`);
  }
  if (preset === 'simply') return Array.from({ length: gap }, (_, i) => `m/44'/145'/0'/0/${i}`);
  if (preset === 'handcash') return ["m/0'"];
  if (preset === 'kallubi') return ['kallubi'];
  return Array.from({ length: gap }, (_, i) => `m/44'/0'/0'/0/${i}`);
}
