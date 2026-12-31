/**
 * Нова версія ставиться сама, щойно це безпечно: немає активного тренування й відкрито екран, де нічого
 * не вводять. На решті екранів чекаємо переходу; кнопка «Оновити» лишається як запасний шлях.
 */
const SAFE = /^#?\/?(exercises|calibrate|exercise\/[^/]+)?\/?$/
export const canUpdateNow = (hash: string, active: boolean) => !active && SAFE.test(hash.split('?')[0])

export const CHECK_EVERY_MS = 30 * 60 * 1000

/** Застосунок на телефоні може жити у фоні днями — перевіряємо нову версію й після повернення, не лише на старті. */
export function watchForUpdates(check: () => void, now: () => number = Date.now) {
  let last = now()
  const maybe = () => { if (!document.hidden && now() - last >= 60_000) { last = now(); check() } }
  document.addEventListener('visibilitychange', maybe)
  setInterval(() => { if (now() - last >= CHECK_EVERY_MS) maybe() }, 60_000)
}
