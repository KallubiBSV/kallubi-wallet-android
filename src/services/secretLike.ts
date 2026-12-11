/**
 * r10: Sieht ein Text nach einem Wallet-Geheimnis aus? (Seed mit gültiger Prüfsumme, WIF, 64-Hex, xprv)
 * r21 (Wiederherstellungs-Prüfung 29.11.): GLEICHE Regel wie Desktop `isSecretLike` (wallet-guard.cjs):
 *  - auch nummerierte / mit Kommas getrennte Seed-Listen („1. wort 2. wort …“) – die Wiederherstellung nimmt sie an
 *    (cleanSeedText), die Zwischenablage wurde danach aber NICHT geleert,
 *  - auch 11+ Wörter, die alle in der BIP39-Liste stehen (Seed mit Tippfehler / angefangene Eingabe).
 * Reine Funktion (kein nativer Import).
 */
import { Mnemonic } from '@bsv/sdk';
import { validateMnemonic } from './wallet';
import { isKeyString } from './crypto';

let WORDS: Set<string> | null = null;
function wordSet(): Set<string> {
  if (!WORDS) WORDS = new Set<string>((new Mnemonic() as unknown as { Wordlist: { value: string[] } }).Wordlist.value);
  return WORDS;
}

/** Wie Desktop seedWordsOf(): Nummern („1.“, „2)“) und Trennzeichen entfernen. */
export function seedWordsOf(t: string): string[] {
  return String(t).toLowerCase().replace(/[0-9]+[.):]?/g, ' ').replace(/[,;:\-–•*]+/g, ' ').trim().split(/\s+/).filter(Boolean);
}

function isSeedWords(words: string[]): boolean {
  if ([12, 15, 18, 21, 24].includes(words.length) && validateMnemonic(words.join(' '))) return true;
  const ws = wordSet();
  if (words.length >= 11 && words.every((w) => ws.has(w))) return true;
  // Vollprüfung 30.11. (V-01): Seed mit Tippfehler (11 richtige + 1 falsches Wort) ist fast der ganze Seed → auch Geheimnis.
  // Gleiche Regel wie Desktop wallet-guard.cjs: 11–25 Wörter aus Buchstaben (3–8 lang), höchstens 2 nicht in der Wortliste.
  if (words.length >= 11 && words.length <= 25 && words.every((w) => /^[a-z]{3,8}$/.test(w))) {
    if (words.filter((w) => !ws.has(w)).length <= 2) return true;
  }
  return false;
}

export function looksLikeSecret(text: string): boolean {
  // Vollprüfung 30.11.: NFKD wie Desktop (bip39 normalisiert so) – z. B. Vollbreit-Buchstaben gelten auf beiden als Seed
  const t = String(text ?? '').normalize('NFKD').trim();
  if (!t) return false;
  if (isKeyString(t)) return true;
  if (/^[xtyz]prv[1-9A-HJ-NP-Za-km-z]{100,112}$/.test(t)) return true;
  if (isSeedWords(t.toLowerCase().split(/\s+/))) return true;
  return isSeedWords(seedWordsOf(t));
}
