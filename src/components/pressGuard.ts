/**
 * R3 (Prüfer A2): Doppeltipp-Sperre ohne Warten auf das Neuzeichnen.
 * Die Sperre ist ein Ref-Objekt: sie greift sofort, auch wenn zwei Tipps im selben Frame ankommen
 * oder der JS-Faden voll ist. Bei async onPress bleibt sie bis zum Ende der Arbeit (finally) gesetzt.
 */
export type LockRef = { current: boolean };
export function guardedPress(
  lock: LockRef,
  onPress: () => void | Promise<unknown>,
  setBusy: (b: boolean) => void,
  alive: LockRef = { current: true },
): () => void {
  return () => {
    if (lock.current) return; // zweiter Tipp, während die erste Arbeit läuft
    lock.current = true;
    let r: unknown;
    try {
      r = onPress();
    } catch (e) {
      lock.current = false;
      throw e;
    }
    if (r && typeof (r as Promise<unknown>).then === 'function') {
      setBusy(true);
      Promise.resolve(r as Promise<unknown>).then(() => {}, () => {}).finally(() => {
        lock.current = false;
        if (alive.current) setBusy(false);
      });
    } else {
      lock.current = false; // synchrone Handler: sofort wieder frei (Verhalten wie bisher)
    }
  };
}
