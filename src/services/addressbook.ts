/**
 * r2: Adressbuch – reine Funktionen (ohne Speicher), damit sie testbar sind.
 * Gespeichert wird in addressbookStore.ts (SecureStore, nie in der Wallet-Datei).
 */
import { ADDRESS_BOOK_MAX } from '../config/wallet';
import { isValidAddress } from './send';
import { cleanText } from './textClean';

export type Contact = { id: string; name: string; address: string; note?: string; createdAt: number };

export function cleanName(name: string): string {
  // Steuerzeichen + Richtungszeichen (Bidi, gegen vertauschte Anzeige) raus, Leerzeichen zusammenfassen, max. 40 Zeichen
  return cleanText(name, 40);
}

export function validateContact(name: string, address: string): { name: string; address: string } {
  const n = cleanName(name);
  const a = String(address ?? '').trim();
  if (!n) throw new Error('NAME_EMPTY');
  if (!isValidAddress(a)) throw new Error('ADDRESS_INVALID');
  return { name: n, address: a };
}

/** Neuen Kontakt hinzufügen oder (gleiche Adresse) umbenennen. Gibt eine NEUE Liste zurück. */
export function upsertContact(list: Contact[], name: string, address: string, id: string, now = Date.now()): Contact[] {
  const v = validateContact(name, address);
  const i = list.findIndex((c) => c.address === v.address);
  if (i >= 0) return list.map((c, j) => (j === i ? { ...c, name: v.name } : c));
  if (list.length >= ADDRESS_BOOK_MAX) throw new Error('BOOK_FULL');
  return [...list, { id, name: v.name, address: v.address, createdAt: now }];
}

export function removeContact(list: Contact[], id: string): Contact[] {
  return list.filter((c) => c.id !== id);
}

export function findByAddress(list: Contact[], address: string): Contact | undefined {
  const a = String(address ?? '').trim();
  return list.find((c) => c.address === a);
}

/** Gespeicherte Liste robust einlesen (kaputte Einträge werden verworfen). */
export function parseContacts(raw: string | null): Contact[] {
  if (!raw) return [];
  try {
    const j = JSON.parse(raw);
    if (!Array.isArray(j)) return [];
    const out: Contact[] = [];
    for (const c of j) {
      if (!c || typeof c.id !== 'string' || typeof c.name !== 'string' || typeof c.address !== 'string') continue;
      if (!isValidAddress(c.address)) continue;
      out.push({ id: c.id, name: cleanName(c.name) || '?', address: c.address.trim(), createdAt: Number(c.createdAt) || 0 });
      if (out.length >= ADDRESS_BOOK_MAX) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function sortContacts(list: Contact[]): Contact[] {
  return [...list].sort((a, b) => a.name.localeCompare(b.name));
}
