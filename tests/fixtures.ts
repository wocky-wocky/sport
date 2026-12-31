/** ТЕСТОВІ FIXTURES. Вигадані значення лише для тестів — у профіль користувача не потрапляють. */
import type { ActiveWorkout, AppData, Band, CalibrationRecord, Day, ExerciseId, Load, TestType } from '../src/domain/types.ts'
import { emptyData } from '../src/storage/schema.ts'
import { getExercise, exercisesFor } from '../src/domain/catalog.ts'
import { CONFIG } from '../src/domain/config.ts'
import { suggestLoad } from '../src/domain/load.ts'
import { applyCalibration } from '../src/engine/calibration.ts'
import { createWorkout, reduce, currentItem, setKey, targetOf, isTimed, type WorkoutEvent } from '../src/workout/machine.ts'
import { finalizeWorkout } from '../src/workout/finalize.ts'
import { buildPlan } from '../src/engine/planner.ts'
import { fromDay } from '../src/domain/dates.ts'
import { crc32, deflateSync } from 'node:zlib'

/**
 * Тести механізмів (ріст, полегшення, біль, перерви) не залежать від того, які числа має програма зараз,
 * тому працюють із закріпленими. Справжня програма перевіряється в bands.test.ts — він цього не викликає.
 */
export function pinProgram() {
  const ranges: Partial<Record<ExerciseId, [number, number]>> = {
    pushup: [8, 15], 'band-row': [10, 15], 'band-press': [8, 12], 'band-pullapart': [12, 20], 'band-curl': [10, 15],
    'band-triceps': [10, 15], 'band-squat': [10, 15], 'band-deadlift': [10, 15], 'band-calf-raise': [15, 25],
  }
  for (const [id, range] of Object.entries(ranges)) {
    const ex = getExercise(id as ExerciseId)
    ex.range = range; delete ex.startBand
  }
  Object.assign(CONFIG.calibration, { maxFraction: 0.7, submaxFraction: 0.8 })
}

export const band = (id: string, extra: Partial<Band> = {}): Band => ({
  id, name: `FIXTURE ${id}`, color: '#888888', maker: '', lengthCm: null, lengthKind: 'unknown', widthMm: null, thicknessMm: null,
  resistance: null, status: 'available', condition: 'unknown', photoId: null, notes: '', createdAt: '2026-01-01T00:00:00.000Z', ...extra,
})

export const withBands = (): AppData => ({ ...emptyData(new Date('2026-01-01T10:00:00Z')), bands: [band('b1'), band('b2'), band('b3')] })

let seq = 0
export const record = (data: AppData, exerciseId: ExerciseId, value: number, date: Day, opts: { load?: Load; testType?: TestType; technique?: 'good' | 'degraded' } = {}): CalibrationRecord => {
  const ex = getExercise(exerciseId)
  return {
    id: `fx-${++seq}`, exerciseId, load: opts.load ?? suggestLoad(ex, data.bands)!, at: `${date}T10:00:00.000Z`, date, value, metric: ex.metric,
    testType: opts.testType ?? 'max', conditions: { fullRom: true, controlledTempo: true, rested: true },
    technique: opts.technique ?? 'good', notes: '', workoutId: null,
  }
}

export const calibrate = (data: AppData, id: ExerciseId, value: number, date: Day, opts: Parameters<typeof record>[4] = {}) =>
  applyCalibration(data, record(data, id, value, date, opts))

export const calibrateDay = (data: AppData, day: 'upper' | 'lower', date: Day) =>
  exercisesFor(day).reduce((d, ex) => calibrate(d, ex.id, ex.metric === 'seconds' ? 60 : Math.round((ex.range[0] + 2) / 0.7), date), data)

export const at = (day: Day, extraMs = 0) => fromDay(day).getTime() + extraMs

/** Пройти активне тренування «людиною», яка виконує value(ціль) на кожному підході. */
export function play(w: ActiveWorkout, value: (target: number | null, w: ActiveWorkout) => number, start: number) {
  let now = start
  const send = (e: WorkoutEvent, advanceMs = 1000) => { now += advanceMs; w = reduce(w, e, now) }
  for (let guard = 0; guard < 500 && w.phase !== 'completed'; guard++) {
    switch (w.phase) {
      case 'warmup': send({ type: 'WARMUP_DONE' }); break
      case 'preparation': send({ type: 'READY' }); break
      case 'rest': case 'transition': send({ type: 'SKIP_REST', key: setKey(w) }); break
      case 'activeSet': {
        const v = value(targetOf(w), w)
        if (!isTimed(currentItem(w))) send({ type: 'COMPLETE_SET', key: setKey(w), value: v })
        else { send({ type: 'STOP_TIMED', key: setKey(w) }, v * 1000) }
        break
      }
      case 'setConfirmation': send({ type: 'COMPLETE_SET', key: setKey(w), value: value(targetOf(w), w) }); break
      default: throw new Error(`unexpected ${w.phase}`)
    }
  }
  return { w, now }
}

/** Спланувати, виконати й завершити тренування в указаний день. */
export function session(data: AppData, type: 'upper' | 'lower', date: Day, value: (t: number | null, w: ActiveWorkout) => number = (t) => t ?? 12, opts: { mode?: 'full' | 'short'; id?: string } = {}) {
  const plan = buildPlan(data, type, opts.mode ?? 'full', date)
  const start = at(date)
  const { w } = play(createWorkout(opts.id ?? `w-${date}-${++seq}`, plan, 10, start), value, start)
  return finalizeWorkout({ ...data, active: w })
}

/** Справжнє PNG-зображення 1×1 заданого кольору. */
export function png(r: number, g = 0, b = 0): Uint8Array {
  const chunk = (type: string, data: Uint8Array) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body) >>> 0, body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(1, 0); head.writeUInt32BE(1, 4); head[8] = 8; head[9] = 2
  return new Uint8Array(Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.from([0, r, g, b]))), chunk('IEND', Buffer.alloc(0)),
  ]))
}
