/**
 * r2: Seed-Kontrolle (wie Desktop r3/r4): 3 zufällige Wortpositionen abfragen,
 * bevor eine NEUE Wallet gespeichert wird. Reine UI-Prüfung – Seed-Erzeugung und
 * Verschlüsselung sind unverändert.
 */
export function pickQuizPositions(wordCount: number, k = 3, rnd: (max: number) => number = secureRandomInt): number[] {
  if (!Number.isInteger(wordCount) || wordCount < 1) throw new Error('Keine Wörter');
  const want = Math.min(k, wordCount);
  const pick: number[] = [];
  let guard = 0;
  while (pick.length < want && guard++ < 1000) {
    const i = rnd(wordCount);
    if (Number.isInteger(i) && i >= 0 && i < wordCount && !pick.includes(i)) pick.push(i);
  }
  if (pick.length < want) throw new Error('Zufall fehlgeschlagen');
  return pick.sort((a, b) => a - b);
}

/** Gibt die Positionen (0-basiert) zurück, die FALSCH beantwortet wurden. */
export function checkQuiz(mnemonic: string, answers: Record<number, string>): number[] {
  const words = String(mnemonic ?? '').trim().split(/\s+/);
  return Object.keys(answers)
    .map(Number)
    .filter((i) => String(answers[i] ?? '').trim().toLowerCase() !== (words[i] ?? '').toLowerCase());
}

export function secureRandomInt(max: number): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] % max;
}

/** R3 (Punkt 6): Kopfzeile des Sicherungs-Bildschirms – nach bestandenem Quiz „Sicherung erledigt“ statt „Sicherung fehlt noch“. */
export function backupHeaderKeys(done: boolean): { title: 'bkDoneTitle' | 'bkBanner'; sub: 'bkBannerSub' | null } {
  return done ? { title: 'bkDoneTitle', sub: null } : { title: 'bkBanner', sub: 'bkBannerSub' };
}
