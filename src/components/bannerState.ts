/**
 * R3 (Prüfer B3): Der Verbindungs-Hinweis bleibt während eines neuen Versuchs stehen (error wird beim Start des Versuchs
 * kurz geleert). Sonst verschwindet er alle 30 s kurz und kommt wieder – der Inhalt darunter springt zweimal.
 */
export function nextOfflineShown(error: unknown, loading: boolean, prevShown: boolean): boolean {
  return error ? true : loading ? prevShown : false;
}
