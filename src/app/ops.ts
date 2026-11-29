/** Зміни даних, ініційовані користувачем. Чисті функції. */
import type { AppData, Band, Day, ExerciseId, Measurement } from '../domain/types.ts'
import { getExercise } from '../domain/catalog.ts'
import { isHarder } from '../domain/load.ts'
import { makeDecision } from '../engine/calibration.ts'
import { CONFIG } from '../domain/config.ts'
import { daysBetween, toDay } from '../domain/dates.ts'

const PHYSICAL = ['lengthCm', 'widthMm', 'thicknessMm'] as const

/** Чи змінилися вже відомі фізичні характеристики (заповнення невідомого — це лише уточнення). */
export function physicalChanged(a: Band, b: Band) {
  const differs = (x: unknown, y: unknown) => x != null && y != null && x !== y
  const ra = a.resistance, rb = b.resistance
  return PHYSICAL.some((k) => differs(a[k], b[k])) || differs(ra?.min, rb?.min) || differs(ra?.max, rb?.max) ||
    (!!ra && !!rb && ra.unit !== rb.unit && (ra.min != null || ra.max != null)) ||
    (a.lengthKind !== 'unknown' && b.lengthKind !== 'unknown' && a.lengthKind !== b.lengthKind)
}

/** Після зміни порядку чи доступності запланований тест має лишатися доступним і справді важчим/легшим. */
function dropStaleTests(d: AppData): AppData {
  const exercises = { ...d.exercises }
  for (const s of Object.values(exercises)) {
    const p = s?.pendingTest
    if (!s || !p) continue
    const ex = getExercise(s.exerciseId)
    const bandGone = !!p.load.bandId && !d.bands.some((b) => b.id === p.load.bandId && b.status !== 'archived')
    const wrongWay = p.reason === 'heavier' ? !isHarder(ex, s.load, p.load, d.bands) : !isHarder(ex, p.load, s.load, d.bands)
    if (bandGone || wrongWay) exercises[s.exerciseId] = { ...s, pendingTest: null }
  }
  return { ...d, exercises }
}

/** `replaced` — людина підтвердила, що це вже інша гума: калібрування з нею треба повторити. */
export function saveBand(d: AppData, band: Band, replaced = false, at = new Date()): AppData {
  const exists = d.bands.some((b) => b.id === band.id)
  let next: AppData = { ...d, bands: exists ? d.bands.map((b) => (b.id === band.id ? band : b)) : [...d.bands, band] }
  if (replaced) {
    const exercises = { ...next.exercises }
    const decisions = [...next.decisions]
    for (const s of Object.values(exercises)) {
      if (!s) continue
      const uses = s.load.bandId === band.id
      if (uses) {
        exercises[s.exerciseId] = { ...s, needsRecalibration: true, pendingTest: null, successStreak: 0, topStreak: 0 }
        decisions.push(makeDecision({ id: `band-${band.id}-${at.getTime()}`, at: at.toISOString(), date: toDay(at), exerciseId: s.exerciseId, workoutId: null }, 'EQUIPMENT_CHANGED', band.name))
      } else if (s.pendingTest?.load.bandId === band.id) exercises[s.exerciseId] = { ...s, pendingTest: null }
    }
    // старі результати лишаються в історії, але з новою гумою не порівнюються
    const calibrations = next.calibrations.map((c) => (c.load.bandId === band.id && !c.excluded ? { ...c, excluded: 'equipment' as const } : c))
    next = { ...next, exercises, decisions, calibrations }
  }
  return dropStaleTests(next)
}

export const bandInUse = (d: AppData, id: string) =>
  d.calibrations.some((c) => c.load.bandId === id) || d.history.some((h) => h.sets.some((s) => s.load.bandId === id)) ||
  !!d.active?.plan.items.some((i) => i.load.bandId === id)

/** Резинка з історією не стирається, а йде в архів — інакше старі результати втратять сенс. */
export const removeBand = (d: AppData, id: string): AppData => dropStaleTests({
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
  return dropStaleTests({ ...d, bands })
}

/**
 * Рішення людини повернути вправу після болю. Це не медичне підтвердження безпеки:
 * спершу полегшене тренування, без тестів і перекалібрування.
 */
export function resumeAfterPain(d: AppData, id: ExerciseId, at = new Date()): AppData {
  const s = d.exercises[id]
  if (!s?.painHold) return d
  const decision = makeDecision({ id: `resume-${at.getTime()}`, at: at.toISOString(), date: toDay(at), exerciseId: id, workoutId: null }, 'PAIN_RESUMED')
  return {
    ...d,
    exercises: { ...d.exercises, [id]: { ...s, painHold: false, painReturn: true, pendingTest: null, rampFactor: CONFIG.pain.returnFactor, successStreak: 0, topStreak: 0 } },
    decisions: [...d.decisions, decision],
  }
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
