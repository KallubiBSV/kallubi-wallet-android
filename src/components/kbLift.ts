/** R3: siehe safe.tsx useKbAnchor. */
/** Reine Rechnung (testbar): wie weit hochscrollen? Alles in Fenster-Koordinaten. */
export function kbLiftFor(input: { y: number; h: number }, buttons: { y: number; h: number }[], kbTop: number, visibleTop: number): number {
  return kbLiftPlan(input, buttons, kbTop, visibleTop).d;
}
/** Nachtest 3.12. (Wiederherstellen): covered = der Knopf bleibt trotz Heben unter der Tastatur (Feld und Knopf passen nicht zusammen ins Bild) → Knopfleiste über der Tastatur zeigen */
export function kbLiftPlan(input: { y: number; h: number }, buttons: { y: number; h: number }[], kbTop: number, visibleTop: number): { d: number; covered: boolean } {
  const below = buttons.filter((b) => b.h > 0 && b.y >= input.y + input.h - 1).sort((a, b) => a.y - b.y)[0];
  if (!below || !(kbTop > 0)) return { d: 0, covered: false };
  const need = below.y + below.h + 12 - kbTop;
  const room = input.y - (visibleTop + 8);
  const d = Math.round(Math.min(need, room));
  return { d: d > 4 ? d : 0, covered: need - Math.max(d, 0) > 4 };
}
