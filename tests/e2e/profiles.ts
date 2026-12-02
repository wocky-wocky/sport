/** Ізольовані демо-профілі для браузерних перевірок. Усі значення вигадані й позначені «ТЕСТ». */
import type { AppData, Day, DayType, HistoryEntry, Load } from '../../src/domain/types.ts'
import { emptyData } from '../../src/storage/schema.ts'
import { MemoryBackend } from '../../src/storage/backend.ts'
import { buildBackup, parseBackup } from '../../src/storage/backup.ts'
import { addDays, toDay, weekday } from '../../src/domain/dates.ts'
import { PREVIEW } from '../../src/domain/availability.ts'
import { DEFAULT_BANDS } from '../../src/domain/defaultBands.ts'
import { applyCalibration } from '../../src/engine/calibration.ts'
import { band, calibrate, record, session } from '../fixtures.ts'

export async function makeProfiles(): Promise<Record<string, string>> {
  const today = toDay()
  const ago = (n: number) => addDays(today, -n)
  const bands = [
    band('t1', { name: 'ТЕСТ жовта', color: '#ffd43b', widthMm: 13, resistance: { min: 5, max: 15, unit: 'kg', conditions: 'тестові дані' } }),
    band('t2', { name: 'ТЕСТ червона', color: '#e5383b', widthMm: 22 }),
    band('t3', { name: 'ТЕСТ чорна', color: '#111111', widthMm: 32 }),
  ]
  // старі сценарії перевіряють власний набір резинок: стандартні тут «уже видалені»
  const base = (): AppData => ({ ...emptyData(new Date(`${ago(40)}T10:00:00`)), bands, seededBands: DEFAULT_BANDS.map((b) => b.id) })
  const L = (bandId: string, setupId: string, variantId = 'band'): Load => ({ variantId, bandId, setupId })
  const bw = (variantId: string): Load => ({ variantId, bandId: null, setupId: 'none' })
  const PLAN = [
    ['pushup', 14, bw('standard')], ['band-row', 16, L('t2', 'feet')], ['band-press', 13, L('t1', 'under-feet')],
    ['band-pullapart', 20, L('t1', 'hands-wide')], ['band-curl', 15, L('t1', 'under-feet')], ['band-triceps', 15, L('t1', 'under-one-foot')],
    ['band-squat', 17, L('t2', 'feet-shoulders')], ['band-deadlift', 17, L('t3', 'under-feet')], ['band-calf-raise', 25, bw('bodyweight')], ['plank', 50, bw('standard')],
  ] as const
  const calibrated = (date: Day, d = base()) => PLAN.reduce((x, [id, v, load]) => calibrate(x, id, v, date, { load }), d)
  /** Поза адаптацією, недавно виконувались. */
  const seasoned = (d: AppData, last: Day): AppData => ({ ...d, exercises: Object.fromEntries(Object.entries(d.exercises).map(([k, s]) => [k, { ...s!, startDate: ago(30), successes: 5, lastPerformed: last }])) })
  const marker = (type: DayType, date: Day): HistoryEntry => ({ id: `demo-${type}-${date}`, type, mode: 'full', date, startedAt: Date.parse(`${date}T10:00:00`), durationSec: 2100, status: 'completed', plannedSets: 0, items: [], sets: [], feedback: {}, wellbeing: null, rating: null, endedEarly: false, statesBefore: {}, statesAfter: {} })

  const out: Record<string, AppData> = {}
  out.calibrated = calibrated(today)

  let h = calibrated(ago(35))
  for (let n = 34; n >= 1; n--) {
    const date = ago(n), type = ({ 1: 'upper', 2: 'lower', 4: 'upper', 5: 'lower' } as Record<number, DayType>)[weekday(date)]
    if (!type) continue
    h = session(h, type, date, (t, w) => (w.plan.items[w.itemIndex].kind === 'test' ? (w.plan.items[w.itemIndex].exerciseId === 'plank' ? 55 : 17) : n === 17 ? Math.max(1, t! - 1) : t!), { id: `hist-${n}` })
  }
  // правдоподібні тривалості: тестовий прогін виконує підходи миттєво
  out.history = {
    ...h,
    history: h.history.map((e, i) => ({ ...e, durationSec: 2100 + (i % 4) * 90, sets: e.sets.map((s) => ({ ...s, restSec: s.restSec == null ? null : 90 + (s.setIndex % 2) * 30 })) })),
    measurements: ([[28, 82.4, 91, 99, 33, 98], [14, 81.8, 89.5, 99.5, 33.5, 97.5], [1, 81.1, 88.5, 100, 34, 97]] as const).map(([n, weightKg, waistCm, chestCm, armCm, hipsCm], i) => ({ id: `m${i}`, date: ago(n), weightKg, waistCm, chestCm, armCm, hipsCm, custom: [] })),
  }

  out.monthly = { ...seasoned(calibrated(ago(33)), ago(4)), history: [marker('lower', ago(2))] }
  out.lower = { ...seasoned(calibrated(ago(19)), ago(4)), history: [marker('upper', ago(2))] }
  out.upper = { ...seasoned(calibrated(ago(19)), ago(4)), history: [marker('lower', ago(2))] }

  let r = seasoned(calibrated(ago(12)), ago(11))
  r = calibrate(r, 'band-row', 18, ago(12), { load: L('t1', 'feet') })
  r = seasoned(r, ago(11))
  const top = (t: number | null, w: { itemIndex: number; plan: { items: { exerciseId: string }[] } }) => (w.plan.items[w.itemIndex].exerciseId === 'band-row' ? 15 : t!)
  r = session(r, 'upper', ago(6), top, { id: 'demo-top-1' })
  r = session(r, 'upper', ago(3), top, { id: 'demo-top-2' })
  out.heavier = { ...r, history: [...r.history, marker('lower', ago(2))] }

  // UX.4: одноручний жим (незатверджений спосіб — лише для збірки попереднього перегляду)
  PREVIEW.unapproved = true
  const single = L('t1', 'under-one-foot-single-arm')
  const sided = (d: AppData, date: Day) => applyCalibration(d, { ...record(d, 'band-press', 14, date, { load: single }), sides: { left: 14, right: 16 } })
  const oneArm = (calibratedOn: Day) => seasoned(calibrate(sided(base(), calibratedOn), 'band-curl', 15, calibratedOn, { load: L('t1', 'under-feet') }), ago(4))
  out.unilateral = { ...oneArm(ago(12)), history: [marker('lower', ago(2))] }
  out.unilateralTest = { ...oneArm(ago(33)), history: [marker('lower', ago(2))] }
  out.bilateral = { ...seasoned(calibrate(base(), 'band-press', 13, ago(12), { load: L('t1', 'under-feet') }), ago(4)), history: [marker('lower', ago(2))] }

  const files: Record<string, string> = {}
  for (const [name, data] of Object.entries(out)) {
    const text = JSON.stringify(await buildBackup(data, new MemoryBackend(), false))
    const parsed = parseBackup(text)
    if (!parsed.ok) throw new Error(`${name}: ${parsed.error}`)
    files[name] = text
  }
  PREVIEW.unapproved = false
  return files
}
