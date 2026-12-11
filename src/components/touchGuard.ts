/**
 * r10b – Tippschutz (Tapjacking) nur auf Senden- und Passwort-/PIN-Bildschirmen.
 * Aktiviert den nativen Wächter: Touches, die durch ein Overlay (vollständig oder teilweise
 * verdeckt, filterTouchesWhenObscured + FLAG_WINDOW_IS_OBSCURED / PARTIALLY_OBSCURED) kommen,
 * werden verworfen. Auf anderen Bildschirmen bleibt der Wächter aus (Blaulicht-Filter o. Ä.
 * sollen dort nicht die ganze App blockieren).
 * Ohne natives Modul (Tests, Web) ist der Aufruf ein No-Op.
 */
import { useEffect } from 'react';
import { NativeModules, Platform } from 'react-native';

type Guard = { acquire: () => void; release: () => void };
const native: Guard | undefined =
  Platform.OS === 'android' ? (NativeModules as { KallubiTouchGuard?: Guard }).KallubiTouchGuard : undefined;

export function useObscuredTouchGuard(active = true) {
  useEffect(() => {
    if (!active || !native?.acquire) return;
    native.acquire();
    return () => { native.release?.(); };
  }, [active]);
}
