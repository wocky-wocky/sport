import type { AppData, Day, Exercise, Load, Metric, Band } from '../domain/types.ts'
import { daysBetween, fromDay, toDay } from '../domain/dates.ts'
import { variantOf } from '../domain/load.ts'
import { fmtSides } from '../domain/sides.ts'
import type { SideValues } from '../domain/types.ts'

export const fmtDate = (d: Day) => fromDay(d).toLocaleDateString('uk-UA', { day: 'numeric', month: 'long' })
export const fmtShort = (d: Day) => fromDay(d).toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' })
export const fmtWeekday = (d: Day) => fromDay(d).toLocaleDateString('uk-UA', { weekday: 'long' })
export const fmtRelative = (d: Day) => {
  const n = daysBetween(toDay(), d)
  return n === 0 ? 'сьогодні' : n === 1 ? 'завтра' : n === -1 ? 'вчора' : n > 1 && n < 7 ? fmtWeekday(d) : fmtDate(d)
}
export const fmtClock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
export const fmtValue = (v: number, m: Metric) => (m === 'seconds' ? `${v} с` : `${v}`)
type Result = { value: number; metric: Metric; sides?: SideValues }
/** Результат підходу чи тесту: для односторонньої вправи — обидві сторони. */
export const fmtResult = (r: Result) => (r.sides ? fmtSides(r.sides) : fmtValue(r.value, r.metric))
/** Кілька підходів одним рядком; пари сторін розділяються крапкою з комою, щоб не зливатися. */
export const fmtResults = (list: Result[]) => list.map(fmtResult).join(list.some((r) => r.sides) ? '; ' : ' / ')
export const minutes = (sec: number) => Math.max(1, Math.round(sec / 60))

/** plural(3, ['підхід','підходи','підходів']) */
export function plural(n: number, [one, few, many]: [string, string, string]) {
  const a = n % 10, b = n % 100
  return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many
}
export const count = (n: number, forms: [string, string, string]) => `${n} ${plural(n, forms)}`
export const SETS: [string, string, string] = ['підхід', 'підходи', 'підходів']
export const EXS: [string, string, string] = ['вправа', 'вправи', 'вправ']
export const WORKOUTS: [string, string, string] = ['тренування', 'тренування', 'тренувань']

/** Назва тесту: місячний, важчої чи легшої резинки (або варіанта), після перерви. */
export function testTitle(kind: 'monthly' | 'heavier' | 'lighter' | 'return', load: Load, from?: Load) {
  if (kind === 'monthly') return 'Місячний контрольний тест'
  if (kind === 'return') return 'Контроль після перерви'
  const band = !!load.bandId && (!from || from.variantId === load.variantId)
  return `Тест ${kind === 'heavier' ? (band ? 'важчої резинки' : 'важчого варіанта') : band ? 'легшої резинки' : 'легшого варіанта'}`
}

export const bandOf = (data: AppData, id: string | null) => data.bands.find((b) => b.id === id)
/** Заявлений діапазон опору — довідка, а не стала вага; порожній рядок, якщо невідомий. */
export function bandRange(band: Band | undefined) {
  const r = band?.resistance
  if (!r || (r.min == null && r.max == null)) return ''
  const unit = r.unit === 'kg' ? 'кг' : 'lb'
  return r.min == null ? `до\u00a0${r.max}\u00a0${unit}` : r.max == null ? `від\u00a0${r.min}\u00a0${unit}` : `${r.min}–${r.max}\u00a0${unit}`
}
export const bandSpecs = (band: Band | undefined) => [bandRange(band), band?.widthMm != null ? `${band.widthMm}\u00a0мм` : ''].filter(Boolean).join(' · ')
export const bandName = (data: AppData, id: string | null) =>
  id == null ? 'Власна вага' : bandOf(data, id)?.name ?? (id.startsWith('legacy-') ? `Стара: ${id.slice(7)}` : 'Видалена резинка')

export function loadLabel(data: AppData, ex: Exercise, load: Load) {
  const v = variantOf(ex, load.variantId)
  const setup = ex.setups.find((s) => s.id === load.setupId)?.name
  const parts = [bandName(data, load.bandId)]
  if (v && ex.variants.length > 1 && v.name !== 'Власна вага') parts.push(v.name)
  if (setup && load.bandId) parts.push(setup)
  return parts.join(' · ')
}
