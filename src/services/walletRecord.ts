/**
 * r4 (Runde 3): Gespeicherten Wallet-Datensatz gegen das entschlüsselte Geheimnis prüfen.
 * Die angezeigte Empfangsadresse (und die Adresse, an die Wechselgeld geht) kommt aus dem Datensatz – sie muss zu Seed + Pfad
 * passen, sonst wird nicht entsperrt (Schutz gegen einen veränderten Datensatz: fremde Empfangsadresse). Reine Funktion.
 */
import { deriveAddress } from './wallet';
import { Net } from './network';

export function assertRecordMatchesSecret(w: { address: string; path: string; network?: Net }, secret: { mnemonic: string; passphrase: string }): void {
  let derived: string;
  try {
    derived = deriveAddress(secret.mnemonic, w.path, secret.passphrase, w.network === 'test' ? 'test' : 'main');
  } catch {
    throw new Error('Wallet-Datensatz ungültig – nicht entsperrt');
  }
  if (derived !== w.address) throw new Error('Wallet-Datensatz passt nicht zum Seed – nicht entsperrt');
}
