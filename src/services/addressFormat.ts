/** r4: Adressen in verbindlichen Ansichten VOLLSTÄNDIG und lesbar (Gruppen zu 4 Zeichen) – gegen Address-Poisoning. */
export function groupAddress(a: string, size = 4): string {
  const s = String(a ?? '').trim();
  if (!s) return '';
  const out: string[] = [];
  for (let i = 0; i < s.length; i += size) out.push(s.slice(i, i + size));
  return out.join(' ');
}
/** Nur für LISTEN (Antippen zeigt alles): Anfang…Ende mit je 6 Zeichen. */
export function listAddress(a: string): string {
  const s = String(a ?? '').trim();
  return s.length <= 18 ? s : `${s.slice(0, 6)}…${s.slice(-6)}`;
}
