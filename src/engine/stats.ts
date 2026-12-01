/** Статистика. Повторення з різним опором ніколи не складаються в «силу». */
import type { AppData, Day, ExerciseId, Load, MuscleId } from '../domain/types.ts'
import { getExercise } from '../domain/catalog.ts'
import { loadKey } from '../domain/load.ts'
import { addDays, weekStart } from '../domain/dates.ts'
import { exclusionOf, isComparableMax, isSuitableTest } from './calibration.ts'
import { fmtSides, isComplete } from '../domain/sides.ts'

export interface Point { date: Day; value: number; valid: boolean; note?: string }
export interface LoadSeries {
  key: string; load: Load; lastDate: Day
  /** Найкращий робочий підхід за кожне тренування. */
  work: Point[]
  /** Контрольні тести; valid=false — непридатні умови, у максимум не йдуть. */
  tests: Point[]
  workBest: Point | null
  testBest: Point | null
}

const best = (points: Point[]) => points.filter((p) => p.valid).reduce<Point | null>((a, p) => (!a || p.value > a.value ? p : a), null)

/** Окремо для кожної комбінації резинка + варіант + спосіб; тести й робочі підходи не змішуються. */
export function exerciseSeries(data: AppData, id: ExerciseId): LoadSeries[] {
  const map = new Map<string, { load: Load; work: Map<Day, Point>; tests: Map<Day, Point> }>()
  const add = (load: Load, kind: 'work' | 'tests', p: Point) => {
    const key = loadKey(load)
    const entry = map.get(key) ?? { load, work: new Map<Day, Point>(), tests: new Map<Day, Point>() }
    map.set(key, entry)
    const old = entry[kind].get(p.date)
    if (!old || (p.valid && !old.valid) || (p.valid === old.valid && p.value > old.value)) entry[kind].set(p.date, p)
  }
  for (const c of data.calibrations) {
    if (c.exerciseId !== id) continue
    const excluded = exclusionOf(data, c)
    const note = excluded === 'equipment' ? 'стара гума' : excluded ? 'не в залік' : c.testType === 'submax' ? 'із запасом' : isSuitableTest(c) ? undefined : 'не в залік'
    add(c.load, 'tests', { date: c.date, value: c.value, valid: isComparableMax(c) && !excluded, note: [c.sides && fmtSides(c.sides), note].filter(Boolean).join(', ') || undefined })
  }
  for (const h of data.history) for (const s of h.sets) {
    if (s.exerciseId === id && s.kind === 'work' && isComplete(s)) add(s.load, 'work', { date: h.date, value: s.value, valid: true, note: s.sides && fmtSides(s.sides) })
  }
  const sorted = (m: Map<Day, Point>) => [...m.values()].sort((a, b) => a.date.localeCompare(b.date))
  return [...map.entries()].map(([key, e]) => {
    const work = sorted(e.work), tests = sorted(e.tests)
    const lastDate = [...work, ...tests].reduce((a, p) => (p.date > a ? p.date : a), '')
    return { key, load: e.load, work, tests, lastDate, workBest: best(work), testBest: best(tests) }
  }).sort((a, b) => b.lastDate.localeCompare(a.lastDate))
}

export function summary(data: AppData, today: Day) {
  const program = data.history.filter((h) => h.type !== 'legacy')
  const week = weekStart(today)
  const month = today.slice(0, 7)
  const inWeek = program.filter((h) => h.date >= week && h.date <= today)
  const inMonth = program.filter((h) => h.date.startsWith(month))
  // регулярність за останні 4 тижні; з початку програми, якщо вона молодша
  const first = program[0]?.date
  const from = addDays(today, -27)
  const since = first && first > from ? first : from
  const span = first ? Math.max(7, Math.round((Date.parse(today) - Date.parse(since)) / 86400000) + 1) : 0
  const expected = Math.round((span / 7) * data.settings.trainingDays.length)
  const recent = program.filter((h) => h.date >= since).length
  return {
    week: inWeek.length,
    month: inMonth.length,
    monthMinutes: Math.round(inMonth.reduce((a, h) => a + h.durationSec, 0) / 60),
    monthSets: inMonth.reduce((a, h) => a + h.sets.filter(isComplete).length, 0),
    total: program.length,
    regularity: expected ? Math.min(100, Math.round((recent / expected) * 100)) : null,
  }
}

/** Приблизна карта навантаження: основний м'яз = 1 підхід, допоміжний = 0.5. Це не вимірювання відновлення чи росту. */
export function muscleLoad(data: AppData, from: Day, to: Day) {
  const load: Partial<Record<MuscleId, number>> = {}
  for (const h of data.history) {
    if (h.type === 'legacy' || h.date < from || h.date > to) continue
    for (const s of h.sets) {
      const ex = getExercise(s.exerciseId)
      if (!ex || s.value <= 0) continue
      for (const m of ex.primary) load[m] = (load[m] ?? 0) + 1
      for (const m of ex.secondary) load[m] = (load[m] ?? 0) + 0.5
    }
  }
  return load
}

/** Зміни навантаження вправи в часі (з калібрувань і тестів). */
export function loadHistory(data: AppData, id: ExerciseId) {
  // id рішення = `<id запису>:<вправа>:<код>`
  const rejected = new Set(data.decisions.filter((d) => d.code.startsWith('HEAVIER_REJECTED') && d.exerciseId === id)
    .map((d) => d.id.split(':').slice(0, -2).join(':')))
  let prev = ''
  return data.calibrations.filter((c) => c.exerciseId === id && !rejected.has(c.id) && exclusionOf(data, c) !== 'blocked').flatMap((c) => {
    const key = loadKey(c.load)
    if (key === prev) return []
    prev = key
    return [{ date: c.date, load: c.load }]
  })
}
