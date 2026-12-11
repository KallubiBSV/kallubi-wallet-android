/** r4: einfache Passwort-Stärke (lokal, ohne Netz). Kein Ersatz für ein gutes Passwort – nur ein ehrlicher Hinweis. */
export const MIN_WALLET_PASSWORD = 12;
const COMMON = ['password', 'passwort', 'qwertz', 'qwerty', '123456', '12345678', 'iloveyou', 'letmein', 'kallubi', 'bitcoin', 'abcdef', 'admin', 'welcome', 'sommer', 'winter', 'hallo'];

export type Strength = { level: 0 | 1 | 2 | 3; tooShort: boolean };

/** 0 = zu kurz/sehr schwach, 1 = schwach, 2 = okay, 3 = stark. */
export function passwordStrength(pw: string): Strength {
  const len = [...pw].length;
  if (len < MIN_WALLET_PASSWORD) return { level: 0, tooShort: true };
  const low = pw.toLowerCase();
  const classes = [/[a-zäöüß]/.test(pw), /[A-ZÄÖÜ]/.test(pw), /\d/.test(pw), /[^A-Za-z0-9äöüÄÖÜß]/.test(pw)].filter(Boolean).length;
  const distinct = new Set([...pw]).size;
  const common = COMMON.some((c) => low.includes(c));
  const sequential = /(.)\1{3,}/.test(pw) || /0123|1234|2345|3456|4567|5678|6789|abcd|bcde|cdef/i.test(pw);
  if (common || sequential || distinct < 6) return { level: 1, tooShort: false };
  // Lange Sätze/Wortfolgen (Leerzeichen) sind stark, auch ohne Sonderzeichen
  const words = pw.trim().split(/\s+/).length;
  if (len >= 20 || (words >= 4 && len >= 16) || (len >= 14 && classes >= 3)) return { level: 3, tooShort: false };
  return { level: classes >= 2 ? 2 : 1, tooShort: false };
}
