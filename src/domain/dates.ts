import type { Day } from './types.ts'

const pad = (n: number) => String(n).padStart(2, '0')

/** Локальна дата (не UTC, інакше після півночі запис потрапляє у «вчора»). */
export const toDay = (d: Date | number = Date.now()): Day => {
  const x = new Date(d)
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`
}
/** Полудень — щоб переходи на літній/зимовий час не зсували дату. */
export const fromDay = (day: Day) => new Date(`${day}T12:00:00`)
export const addDays = (day: Day, n: number): Day => { const d = fromDay(day); d.setDate(d.getDate() + n); return toDay(d) }
export const daysBetween = (from: Day, to: Day) => Math.round((fromDay(to).getTime() - fromDay(from).getTime()) / 86400000)
export const weekday = (day: Day) => fromDay(day).getDay()
/** Понеділок тижня, якому належить дата. */
export const weekStart = (day: Day): Day => addDays(day, -((weekday(day) + 6) % 7))
