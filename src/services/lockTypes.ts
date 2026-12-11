export type AppLock = {
  id: string
  sats: number
  /** Zeitpunkt, ab dem Freigabe erlaubt ist */
  unlockUnix: number
  walletAddress: string
  createdAt: number
  /** gesetzt wenn Nutzer nach Ablauf freigegeben hat */
  releasedAt?: number
  /** active = noch in Kraft bzw. wartend auf Freigabe-Klick; released = Historie */
  status: 'active' | 'released'
  /** r4 Spar-Tresor: Name, Sparziel (sats), gewünschte Wartezeit beim vorzeitigen Aufheben */
  name?: string
  goalSats?: number
  /** Zeitpunkt (ms), an dem der Nutzer das vorzeitige Aufheben angefragt hat (startet die Abkühlzeit) */
  earlyRequestedAt?: number
}


/** Summe aktiver Locks (noch nicht freigegeben, Zeit egal – blockiert bis release) */
export function activeLockedSats(
  list: AppLock[],
  address: string,
  _nowUnix = Math.floor(Date.now() / 1000)
): number {
  return list
    .filter((l) => l.walletAddress === address && l.status === 'active')
    .reduce((s, l) => s + l.sats, 0)
}

export function locksForAddress(list: AppLock[], address: string): AppLock[] {
  return list.filter((l) => l.walletAddress === address)
}
