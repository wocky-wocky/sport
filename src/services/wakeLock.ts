import { useEffect } from 'react'

/** Тримає екран увімкненим, якщо браузер це вміє (лише у захищеному контексті). */
export function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let alive = true
    const request = () => {
      if (document.hidden) return
      navigator.wakeLock.request('screen').then((l) => { if (alive) lock = l; else void l.release() }).catch(() => {})
    }
    request()
    document.addEventListener('visibilitychange', request)
    return () => { alive = false; document.removeEventListener('visibilitychange', request); lock?.release().catch(() => {}) }
  }, [on])
}
export const wakeLockSupported = () => 'wakeLock' in navigator
