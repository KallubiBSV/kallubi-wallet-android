/**
 * Farben – "Clean Dark" (wie Desktop-Wallet r4) + r4 "Light" (warmes Weiß #F5F1E8 aus dem Kallubi-Styleguide).
 * `colors` ist ein veränderbares Objekt: applyTheme() tauscht die Palette, `themed()` baut Styles danach neu auf.
 * Alte Schlüssel bleiben erhalten, damit alle Seiten weiter funktionieren.
 */
export const darkColors = {
  bg: '#07070b',
  bgElevated: '#0c0c12',
  panel: '#101017',
  card: '#121219',
  card2: '#0e0e14',
  cardBorder: '#1f1f2a',
  line2: '#2a2a37',
  gold: '#e2b15c',
  goldSoft: '#c89546',
  goldText: '#f3d08c',
  onGold: '#16120a',
  text: '#eceef4',
  muted: '#9a9bab',
  dim: '#6d6e80',
  ok: '#34d399',
  danger: '#f06a5b',
  warnBg: 'rgba(226,177,92,0.07)',
  warnBorder: 'rgba(226,177,92,0.4)',
  dangerBg: 'rgba(240,106,91,0.08)',
  dangerBorder: 'rgba(240,106,91,0.45)',
  okBg: 'rgba(52,211,153,0.08)',
  input: '#0b0b10',
  inputBorder: '#2a2a37',
  goldTint: '#1c160b',
  overlay: 'rgba(0,0,0,0.55)',
};
export type Palette = typeof darkColors;

/** Helle Palette. Gold-Texte sind abgedunkelt, damit sie auf Weiß lesbar bleiben (Kontrast ≥ 4,5:1 geprüft in tests/theme.test.ts). */
export const lightColors: Palette = {
  bg: '#f6f2e9',
  bgElevated: '#fffdf8',
  panel: '#ffffff',
  card: '#ffffff',
  card2: '#f3eee1',
  cardBorder: '#e3dac4',
  line2: '#d3c8ad',
  gold: '#9a6a12',
  goldSoft: '#b98a2e',
  goldText: '#6f4b07',
  onGold: '#ffffff',
  text: '#17171c',
  muted: '#5a5b6b',
  dim: '#6b6c7a',
  ok: '#0b7d57',
  danger: '#b3261e',
  warnBg: 'rgba(154,106,18,0.08)',
  warnBorder: 'rgba(154,106,18,0.45)',
  dangerBg: 'rgba(179,38,30,0.07)',
  dangerBorder: 'rgba(179,38,30,0.45)',
  okBg: 'rgba(11,125,87,0.08)',
  input: '#ffffff',
  inputBorder: '#cfc4a8',
  goldTint: '#f8ecd0',
  overlay: 'rgba(20,16,8,0.45)',
};

export type ThemeMode = 'dark' | 'light';
export const colors: Palette = { ...darkColors };
let version = 0;
let current: ThemeMode = 'dark';
export function applyTheme(mode: ThemeMode): void {
  if (mode === current && version > 0) return;
  Object.assign(colors, mode === 'light' ? lightColors : darkColors);
  current = mode;
  version++;
}
export const currentTheme = (): ThemeMode => current;

/** Styles, die sich beim Themenwechsel neu aufbauen: `const styles = themed(() => StyleSheet.create({...}))`. */
export function themed<T extends object>(factory: () => T): T {
  let v = -1;
  let cache: T;
  const get = (): T => {
    if (v !== version) {
      cache = factory();
      v = version;
    }
    return cache;
  };
  return new Proxy({} as T, {
    get: (_t, p) => (get() as any)[p],
    has: (_t, p) => p in (get() as any),
    ownKeys: () => Reflect.ownKeys(get()),
    getOwnPropertyDescriptor: (_t, p) => ({ enumerable: true, configurable: true, value: (get() as any)[p] }),
  });
}

/** WCAG-Kontrast (für Tests) */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => {
      const s = x / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

export const radius = 16;
export const space = { xs: 6, sm: 10, md: 14, lg: 20, xl: 28 };
export const mono = 'monospace';
