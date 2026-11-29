/** Статистика. Повторення з різним опором ніколи не складаються в «силу». */
import type { AppData, Day, ExerciseId, Load, MuscleId } from '../domain/types.ts'
import { getExercise } from '../domain/catalog.ts'
import { loadKey } from '../domain/load.ts'
import { addDays, weekStart } from '../domain/dates.ts'

export interface Point { date: Day; value: number; kind: 'work' | 'test' }
export interface LoadSeries { key: string; load: Load; points: Point[]; best: number; bestDate: Day }

/** Найкращий підхід за день для кожної комбінації резинка + варіант + спосіб. */
export function exerciseSeries(data: AppData, id: ExerciseId): LoadSeries[] {
  const map = new Map<string, { load: Load; days: Map<string, Point> }>()
  const add = (load: Load, date: Day, value: number, kind: Point['kind']) => {
    const key = loadKey(load)
    const entry = map.get(key) ?? { load, days: new Map<string, Point>() }
    map.set(key, entry)
    const k = `${date}:${kind}`
    if (value > (entry.days.get(k)?.value ?? 0)) entry.days.set(k, { date, value, kind })
  }
  for (const c of data.calibrations) if (c.exerciseId === id) add(c.load, c.date, c.value, 'test')
  for (const h of data.history) for (const s of h.sets) if (s.exerciseId === id && s.kind === 'work') add(s.load, h.date, s.value, 'work')
  return [...map.entries()].map(([key, e]) => {
    const points = [...e.days.values()].sort((a, b) => a.date.localeCompare(b.date))
    const best = points.reduce((a, p) => (p.value > a.value ? p : a), points[0])
    return { key, load: e.load, points, best: best.value, bestDate: best.date }
  }).sort((a, b) => b.points[b.points.length - 1].date.localeCompare(a.points[a.points.length - 1].date))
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
    monthSets: inMonth.reduce((a, h) => a + h.sets.length, 0),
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
  const rejected = new Set(data.decisions.filter((d) => d.code === 'HEAVIER_REJECTED' && d.exerciseId === id)
    .map((d) => d.id.split(':').slice(0, -2).join(':')))
  let prev = ''
  return data.calibrations.filter((c) => c.exerciseId === id && !rejected.has(c.id)).flatMap((c) => {
    const key = loadKey(c.load)
    if (key === prev) return []
    prev = key
    return [{ date: c.date, load: c.load }]
  })
}
