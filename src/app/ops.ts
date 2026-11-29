/** Зміни даних, ініційовані користувачем. Чисті функції. */
import type { AppData, Band, Day, Measurement } from '../domain/types.ts'
import { CONFIG } from '../domain/config.ts'
import { daysBetween } from '../domain/dates.ts'

export const saveBand = (d: AppData, band: Band): AppData => ({
  ...d, bands: d.bands.some((b) => b.id === band.id) ? d.bands.map((b) => (b.id === band.id ? band : b)) : [...d.bands, band],
})

export const bandInUse = (d: AppData, id: string) =>
  d.calibrations.some((c) => c.load.bandId === id) || d.history.some((h) => h.sets.some((s) => s.load.bandId === id)) ||
  !!d.active?.plan.items.some((i) => i.load.bandId === id)

/** Резинка з історією не стирається, а йде в архів — інакше старі результати втратять сенс. */
export const removeBand = (d: AppData, id: string): AppData => ({
  ...d, bands: bandInUse(d, id) ? d.bands.map((b) => (b.id === id ? { ...b, status: 'archived' as const } : b)) : d.bands.filter((b) => b.id !== id),
})

/** Переставити серед неархівних: порядок списку = відносна складність. */
export function moveBand(d: AppData, id: string, dir: -1 | 1): AppData {
  const bands = [...d.bands]
  const from = bands.findIndex((b) => b.id === id)
  let to = from + dir
  while (bands[to]?.status === 'archived') to += dir
  if (from < 0 || !bands[to]) return d
  ;[bands[from], bands[to]] = [bands[to], bands[from]]
  return { ...d, bands }
}

export const saveMeasurement = (d: AppData, m: Measurement): AppData => ({
  ...d, measurements: [...d.measurements.filter((x) => x.id !== m.id), m].sort((a, b) => a.date.localeCompare(b.date)),
})

export function reminders(d: AppData, today: Day) {
  const R = CONFIG.reminders
  const done = d.history.filter((h) => h.type !== 'legacy')
  const lastM = d.measurements[d.measurements.length - 1]?.date
  const lastP = [...d.photos].map((p) => p.date).sort().pop()
  const since = d.lastBackupAt
  const newWorkouts = done.filter((h) => !since || h.startedAt > Date.parse(since)).length
  const worth = done.length + d.calibrations.length > 0
  const age = daysBetween((since ?? d.createdAt).slice(0, 10), today)
  return {
    backup: worth && (newWorkouts >= R.backupWorkouts || age >= R.backupDays),
    // пропонуємо лише після того, як людина почала цим користуватися
    measurements: lastM ? daysBetween(lastM, today) >= R.measurementDays : done.length > 0,
    photos: lastP ? daysBetween(lastP, today) >= R.photoDays : done.length > 0,
  }
}
