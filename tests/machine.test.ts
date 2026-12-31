import test from 'node:test'
import assert from 'node:assert/strict'
import type { ActiveWorkout } from '../src/domain/types.ts'
import { buildPlan } from '../src/engine/planner.ts'
import { createWorkout, reduce, remainingSec, setKey, type WorkoutEvent } from '../src/workout/machine.ts'
import { cuesFor } from '../src/workout/cues.ts'
import { finalizeWorkout } from '../src/workout/finalize.ts'
import { calibrate, play, withBands, pinProgram } from './fixtures.ts'

pinProgram()

const T0 = Date.parse('2026-03-10T10:00:00Z')
const data = () => calibrate(calibrate(withBands(), 'band-row', 18, '2026-03-02'), 'band-curl', 18, '2026-03-02')
const holdData = () => calibrate(withBands(), 'plank', 50, '2026-03-02')

function driver(w: ActiveWorkout) {
  const d = {
    w, now: T0,
    send(e: WorkoutEvent, ms = 0) { d.now += ms; d.w = reduce(d.w, e, d.now); return d.w },
    /** Реальний хід часу: тік щосекунди. */
    run(sec: number) { for (let i = 0; i < sec; i++) d.send({ type: 'TICK', visible: true }, 1000); return d.w },
  }
  return d
}
const start = (type: 'upper' | 'lower' = 'upper', source = data()) => driver(createWorkout('w1', buildPlan(source, type, 'full', '2026-03-10'), 10, T0))

test('основний сценарій: розминка → підготовка → підхід → відпочинок → перехід → кінець', () => {
  const d = start()
  d.run(300)
  assert.equal(d.w.phase, 'preparation')
  assert.equal(d.w.deadline, null, 'перша вправа чекає підтвердження обладнання')
  d.send({ type: 'READY' })
  assert.equal(d.w.phase, 'activeSet')
  d.send({ type: 'COMPLETE_SET', key: setKey(d.w), value: 12 }, 40000)
  assert.equal(d.w.phase, 'rest')
  assert.equal(remainingSec(d.w, d.now), 120)
  d.run(120)
  assert.equal(d.w.phase, 'activeSet')
  assert.equal(d.w.results[0].restSec, 120)
  d.send({ type: 'COMPLETE_SET', key: setKey(d.w), value: 11 }, 1000)
  assert.equal(d.w.phase, 'transition')
  d.run(120)
  assert.equal(d.w.phase, 'preparation')
})

test('подвійний тап не створює другий підхід', () => {
  const d = start(); d.send({ type: 'WARMUP_DONE' }); d.send({ type: 'READY' })
  const key = setKey(d.w)
  d.send({ type: 'COMPLETE_SET', key, value: 12 })
  d.send({ type: 'COMPLETE_SET', key, value: 12 }, 50)
  assert.equal(d.w.results.length, 1)
  assert.equal(d.w.phase, 'rest')
  d.send({ type: 'SKIP_REST', key: setKey(d.w) })
  d.send({ type: 'SKIP_REST', key: setKey(d.w) })
  assert.equal(d.w.phase, 'activeSet')
})

test('повернення з фону: залишок із дедлайну, підхід не зараховується', () => {
  const d = start(); d.send({ type: 'WARMUP_DONE' }); d.send({ type: 'READY' }); d.send({ type: 'COMPLETE_SET', key: setKey(d.w), value: 12 })
  d.send({ type: 'TICK', visible: true }, 45000)
  assert.equal(d.w.phase, 'rest')
  assert.equal(remainingSec(d.w, d.now), 75)
  d.send({ type: 'TICK', visible: true }, 3600000)
  assert.equal(d.w.phase, 'activeSet')
  d.send({ type: 'TICK', visible: true }, 3600000)
  assert.equal(d.w.results.length, 1, 'минулий час не виконує вправу')
})

const plankAt = () => {
  const d = start('lower', holdData())
  d.send({ type: 'WARMUP_DONE' }); d.send({ type: 'READY' })
  assert.equal(d.w.phase, 'preparation'); assert.equal(remainingSec(d.w, d.now), 10)
  d.run(10)
  assert.equal(d.w.phase, 'activeSet')
  return d
}

test('планка: відлік, автозавершення, збережена тривалість', () => {
  const d = plankAt()
  d.run(30)
  assert.equal(d.w.phase, 'rest')
  assert.deepEqual([d.w.results[0].value, d.w.results[0].source], [30, 'timer'])
  d.run(60)
  assert.equal(d.w.phase, 'preparation', 'після відпочинку — відлік, а не одразу вправа')
  assert.equal(remainingSec(d.w, d.now), 10)
})

test('планка: дострокове завершення зберігає фактичні секунди', () => {
  const d = plankAt(); d.run(12)
  d.send({ type: 'STOP_TIMED', key: setKey(d.w) })
  assert.deepEqual([d.w.phase, d.w.confirmValue], ['setConfirmation', 12])
  d.send({ type: 'COMPLETE_SET', key: setKey(d.w), value: 12 })
  assert.equal(d.w.results[0].value, 12)
})

test('планка у фоні вимагає підтвердження', () => {
  const d = plankAt()
  d.send({ type: 'TICK', visible: true }, 600000)
  assert.deepEqual([d.w.phase, d.w.results.length, d.w.unverified], ['setConfirmation', 0, true])
  const e = plankAt(); e.run(5); e.send({ type: 'HIDDEN' }); e.run(30)
  assert.deepEqual([e.w.phase, e.w.results.length], ['setConfirmation', 0])
})

test('підготовка, що закінчилась у фоні, не запускає вправу', () => {
  const d = start('lower', holdData()); d.send({ type: 'WARMUP_DONE' }); d.send({ type: 'READY' })
  d.send({ type: 'TICK', visible: true }, 60000)
  assert.deepEqual([d.w.phase, d.w.deadline], ['preparation', null])
})

test('пауза й додавання 30 с', () => {
  const d = start(); d.send({ type: 'WARMUP_DONE' }); d.send({ type: 'READY' }); d.send({ type: 'COMPLETE_SET', key: setKey(d.w), value: 12 })
  d.run(20); d.send({ type: 'PAUSE' }); d.run(500)
  assert.equal(remainingSec(d.w, d.now), 100)
  d.send({ type: 'RESUME' })
  assert.equal(remainingSec(d.w, d.now), 100)
  d.send({ type: 'ADJUST_REST', deltaSec: 30, remember: false })
  assert.equal(remainingSec(d.w, d.now), 130)
  d.run(130)
  assert.equal(d.w.results[0].restSec, 150)
})

test('зміна тривалості відпочинку запам’ятовується для вправи', () => {
  const d = start('lower', holdData()); d.send({ type: 'WARMUP_DONE' }); d.send({ type: 'READY' }); d.run(40)
  d.send({ type: 'ADJUST_REST', deltaSec: -15, remember: true })
  assert.equal(d.w.restOverrides.plank, 45)
})

test('переривання й відновлення після перезавантаження (JSON round-trip)', () => {
  const d = start(); d.send({ type: 'WARMUP_DONE' }); d.send({ type: 'READY' }); d.send({ type: 'COMPLETE_SET', key: setKey(d.w), value: 12 })
  d.send({ type: 'INTERRUPT' })
  d.w = JSON.parse(JSON.stringify(d.w))
  d.send({ type: 'TICK', visible: true }, 7200000)
  assert.equal(d.w.phase, 'interrupted')
  d.send({ type: 'CONTINUE' })
  assert.deepEqual([d.w.phase, d.w.results.length, remainingSec(d.w, d.now)], ['rest', 1, 120])
})

test('переведення годинника компенсується; назад — обмежується', () => {
  const d = start(); const before = remainingSec(d.w, d.now)
  d.now += 3600000; d.send({ type: 'CLOCK_SHIFT', deltaMs: 3600000 })
  assert.equal(remainingSec(d.w, d.now), before)
  d.now -= 7200000; d.send({ type: 'TICK', visible: true })
  assert.equal(remainingSec(d.w, d.now), 300)
})

test('біль: негайно припинити вправу й перейти далі', () => {
  const d = start(); d.send({ type: 'WARMUP_DONE' }); d.send({ type: 'READY' })
  d.send({ type: 'SKIP_EXERCISE', exerciseId: 'band-row', pain: true })
  assert.deepEqual([d.w.phase, d.w.itemIndex, d.w.feedback['band-row']?.pain], ['preparation', 1, true])
  d.send({ type: 'SKIP_EXERCISE', exerciseId: 'band-row', pain: true })
  assert.equal(d.w.itemIndex, 1)
  d.send({ type: 'SKIP_EXERCISE', exerciseId: 'band-curl', pain: false })
  assert.equal(d.w.phase, 'completed')
  const out = finalizeWorkout({ ...data(), active: d.w })
  assert.equal(out.history[0].status, 'partial')
  assert.ok(out.decisions.some((x) => x.code === 'PAIN_HOLD'))
  assert.ok(out.decisions.some((x) => x.code === 'SKIPPED_HOLD'))
})

test('дострокове завершення зберігає виконане; порожнє — не записується; без дублів', () => {
  const d = start(); d.send({ type: 'FINISH' })
  const empty = finalizeWorkout({ ...data(), active: d.w })
  assert.deepEqual([empty.history.length, empty.active], [0, null])
  const full = play(createWorkout('w2', buildPlan(data(), 'upper', 'full', '2026-03-10'), 10, T0), (t) => t!, T0).w
  const once = finalizeWorkout({ ...data(), active: full })
  const twice = finalizeWorkout({ ...once, active: full })
  assert.deepEqual([twice.history.length, twice.decisions.length], [1, once.decisions.length])
  assert.equal(new Set(once.history[0].sets.map((s) => s.key)).size, once.history[0].sets.length)
})

test('сигнали: останні 3 секунди, а після фону — жодної черги', () => {
  const d = start(); d.send({ type: 'WARMUP_DONE' }); d.send({ type: 'READY' }); d.send({ type: 'COMPLETE_SET', key: setKey(d.w), value: 12 })
  const heard: string[] = []
  for (let i = 0; i < 120; i++) { const p = d.w, pn = d.now; d.send({ type: 'TICK', visible: true }, 1000); heard.push(...cuesFor(p, d.w, pn, d.now)) }
  assert.deepEqual(heard, ['tick', 'tick', 'tick', 'restDone'])
  d.send({ type: 'COMPLETE_SET', key: setKey(d.w), value: 12 })
  const p = d.w, pn = d.now; d.send({ type: 'TICK', visible: true }, 500000)
  assert.deepEqual(cuesFor(p, d.w, pn, d.now), [])
})

test('паузи й перерви не входять у тривалість тренування', () => {
  const d = start(); d.send({ type: 'WARMUP_DONE' }, 100000); d.send({ type: 'READY' }); d.send({ type: 'COMPLETE_SET', key: setKey(d.w), value: 12 }, 50000)
  d.send({ type: 'INTERRUPT' }); d.send({ type: 'FINISH' }, 5 * 3600000)
  assert.equal(finalizeWorkout({ ...data(), active: d.w }).history[0].durationSec, 150)
})
