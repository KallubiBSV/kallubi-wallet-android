/** r2: Adressbuch im SecureStore (Android-Keystore-verschlüsselt). Web: localStorage (nur Vorschau). */
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { Contact, parseContacts, removeContact, upsertContact } from './addressbook';
import { newWalletId } from './importFile';
import { getNetwork } from './network';

/** r3: je Netz ein eigenes Adressbuch (Mainnet-Schlüssel unverändert, damit alte Einträge erhalten bleiben). */
const keyFor = () => (getNetwork() === 'test' ? 'kallubi_addressbook_test_v1' : 'kallubi_addressbook_v1');

export async function loadContacts(): Promise<Contact[]> {
  const KEY = keyFor();
  const raw = Platform.OS === 'web' ? globalThis.localStorage?.getItem(KEY) ?? null : await SecureStore.getItemAsync(KEY);
  return parseContacts(raw);
}
async function save(list: Contact[]): Promise<void> {
  const KEY = keyFor();
  const raw = JSON.stringify(list);
  if (Platform.OS === 'web') globalThis.localStorage?.setItem(KEY, raw);
  else await SecureStore.setItemAsync(KEY, raw);
}
export async function addContact(name: string, address: string): Promise<Contact[]> {
  const next = upsertContact(await loadContacts(), name, address, newWalletId());
  await save(next);
  return next;
}
export async function deleteContact(id: string): Promise<Contact[]> {
  const next = removeContact(await loadContacts(), id);
  await save(next);
  return next;
}
