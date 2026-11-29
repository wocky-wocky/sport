import { useEffect } from 'react'

type Nav = { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } }
type Doc = Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>

/** Тримати екран увімкненим, поки не викликано повернуту функцію. Без API нічого не робить. */
export function keepAwake(nav: Nav, doc: Doc): () => void {
  if (!nav.wakeLock) return () => {}
  let lock: { release(): Promise<void> } | null = null
  let alive = true
  const request = () => {
    if (doc.hidden || !alive) return
    // браузер знімає замок при згортанні, тому після повернення просимо знову
    nav.wakeLock!.request('screen').then((l) => { if (alive) lock = l; else void l.release().catch(() => {}) }).catch(() => {})
  }
  request()
  doc.addEventListener('visibilitychange', request)
  return () => { alive = false; doc.removeEventListener('visibilitychange', request); void lock?.release().catch(() => {}) }
}

export function useWakeLock(on: boolean) {
  useEffect(() => (on ? keepAwake(navigator as unknown as Nav, document) : undefined), [on])
}
export const wakeLockSupported = () => 'wakeLock' in navigator
