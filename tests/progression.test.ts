import test from 'node:test'
import assert from 'node:assert/strict'
import type { AppData } from '../src/domain/types.ts'
import { buildPlan, estimateSec, isAdaptation } from '../src/engine/planner.ts'
import { CONFIG } from '../src/domain/config.ts'
import { addDays } from '../src/domain/dates.ts'
import { canReassess, finalizeWorkout, reassess } from '../src/workout/finalize.ts'
import { createWorkout } from '../src/workout/machine.ts'
import { at, calibrate, calibrateDay, play, session, withBands, pinProgram } from './fixtures.ts'

pinProgram()

const D = '2026-03-02'
/** Стан після адаптації, щоб перевіряти повний обсяг. */
const seasoned = (value = 18): AppData => {
  const d = calibrate(withBands(), 'band-row', value, '2026-02-01')
  const s = d.exercises['band-row']!
  return { ...d, exercises: { 'band-row': { ...s, successes: 5, lastPerformed: '2026-02-27', lastCalibrationDate: '2026-02-20' } } }
}
const row = (d: AppData) => d.exercises['band-row']!
const codes = (d: AppData) => d.decisions.filter((x) => x.workoutId === d.history.at(-1)!.id).map((x) => x.code)

test('адаптація: 2 підходи, потім повний обсяг', () => {
  const d = calibrate(withBands(), 'band-row', 18, D)
  assert.equal(buildPlan(d, 'upper', 'full', addDays(D, 1)).items[0].targets.length, 2)
  assert.equal(isAdaptation({ ...row(d), successes: 3 }, addDays(D, 7)), false)
  assert.equal(isAdaptation({ ...row(d), successes: 1 }, addDays(D, 8)), true)
  assert.equal(isAdaptation({ ...row(d), successes: 1 }, addDays(D, 14)), false)
  assert.equal(isAdaptation({ ...row(d), successes: 0 }, addDays(D, 20)), true)
})

test('успіх без відгуку: ціль росте після другого успіху, рівно на одне повторення, резинка та сама', () => {
  const d0 = seasoned()
  const a = session(d0, 'upper', D)
  assert.deepEqual(row(d0).targets, [12, 11, 10])
  assert.deepEqual(row(a).targets, [12, 11, 10])
  assert.deepEqual(codes(a), ['SUCCESS_WAIT'])
  const d = session(a, 'upper', addDays(D, 3))
  assert.deepEqual(row(d).targets, [12, 11, 11])
  assert.equal(row(d).load.bandId, row(d0).load.bandId)
  assert.deepEqual(codes(d), ['INCREASE_TARGET'])
  assert.ok(d.decisions.at(-1)!.text.length > 10)
})

test('поодиноке невиконання зберігає навантаження, повторне — знижує й додає відпочинок', () => {
  const fail = (t: number | null) => t! - 2
  const a = session(seasoned(), 'upper', D, fail)
  assert.deepEqual(row(a).targets, [12, 11, 10])
  assert.deepEqual(codes(a), ['SINGLE_FAIL_HOLD'])
  const b = session(a, 'upper', addDays(D, 3), fail)
  assert.deepEqual(row(b).targets, [10, 9, 8])
  assert.equal(row(b).restBonusSec, 15)
  assert.ok(codes(b).includes('REPEATED_FAIL_REDUCE'))
  assert.equal(codes(b).includes('LIGHTER_SUGGESTED'), false, 'легшої резинки немає')
})

test('повторне невиконання нижче діапазону пропонує тест легшої резинки', () => {
  let d = calibrate(withBands(), 'band-row', 15, '2026-02-01', { load: { variantId: 'band', bandId: 'b2', setupId: 'feet' } })
  d = { ...d, exercises: { 'band-row': { ...row(d), successes: 5, lastPerformed: '2026-02-27', lastCalibrationDate: '2026-02-20' } } }
  d = session(d, 'upper', D, () => 6)
  d = session(d, 'upper', addDays(D, 3), () => 6)
  assert.equal(row(d).pendingTest?.reason, 'lighter')
  assert.equal(row(d).pendingTest?.load.bandId, 'b1')
})

test('верхня межа двічі поспіль → тест важчої резинки, без автоматичної заміни', () => {
  let d = session(seasoned(), 'upper', D, () => 15)
  assert.deepEqual(codes(d), ['TOP_REACHED_ONCE'])
  assert.equal(row(d).pendingTest, null)
  d = session(d, 'upper', addDays(D, 3), () => 15)
  assert.ok(codes(d).includes('HEAVIER_SUGGESTED'))
  assert.equal(row(d).load.bandId, 'b1')
  const item = buildPlan(d, 'upper', 'full', addDays(D, 6)).items[0]
  assert.deepEqual([item.kind, item.testType, item.load.bandId], ['test', 'heavier', 'b2'])
})

const pending = () => session(session(seasoned(), 'upper', D, () => 15), 'upper', addDays(D, 3), () => 15)

test('успішний тест важчої резинки переводить на неї', () => {
  const d = session(pending(), 'upper', addDays(D, 7), () => 16)
  assert.equal(row(d).load.bandId, 'b2')
  assert.deepEqual(row(d).targets, [11, 10, 9])
  assert.ok(codes(d).includes('HEAVIER_ACCEPTED'))
})

test('невдалий тест важчої резинки лишає поточну', () => {
  const before = pending()
  const d = session(before, 'upper', addDays(D, 7), () => 8)
  assert.equal(row(d).load.bandId, 'b1')
  assert.deepEqual(row(d).targets, row(before).targets)
  assert.equal(row(d).pendingTest, null)
  assert.ok(codes(d).includes('HEAVIER_REJECTED'))
  assert.equal(d.calibrations.at(-1)!.load.bandId, 'b2')
  assert.equal(row(d).lastCalibrationDate, row(before).lastCalibrationDate, 'місячний тест не відсувається')
})

test('місячний тест: через 30 днів, один за тренування, першим, з обмеженим стрибком', () => {
  let d = calibrateDay(withBands(), 'upper', D)
  assert.ok(buildPlan(d, 'upper', 'full', addDays(D, 29)).items.every((i) => i.kind === 'work' || i.testType !== 'monthly'))
  d = { ...d, exercises: Object.fromEntries(Object.entries(d.exercises).map(([k, s]) => [k, { ...s!, lastPerformed: addDays(D, 27), successes: 5 }])) }
  const plan = buildPlan(d, 'upper', 'full', addDays(D, 30))
  assert.equal(plan.items.filter((i) => i.kind === 'test').length, 1)
  assert.equal(plan.items[0].testType, 'monthly')
  assert.equal(buildPlan(d, 'upper', 'short', addDays(D, 30)).items.filter((i) => i.kind === 'test').length, 0)
  const id = plan.items[0].exerciseId
  const after = session(d, 'upper', addDays(D, 30), (t, w) => (w.plan.items[w.itemIndex].kind === 'test' ? 99 : t!))
  assert.equal(after.exercises[id]!.targets[0] <= d.exercises[id]!.targets[0] + 3, true)
  assert.equal(after.exercises[id]!.lastCalibrationDate, addDays(D, 30))
  // UX.3: контрольний тест не перераховує цілі за формулою
  assert.deepEqual(codes(after).filter((c) => c.startsWith('CONTROL')), ['CONTROL_CONFIRMED'])
  assert.deepEqual(after.exercises[id]!.targets, d.exercises[id]!.targets)
})

test('перерва >14 днів: тимчасово легше, постійні цілі не змінюються, тест не ставиться', () => {
  const d = seasoned()
  const mid = buildPlan(d, 'upper', 'full', '2026-03-18').items[0]
  assert.equal(mid.adjust, CONFIG.breaks.easeFactor)
  assert.deepEqual(mid.targets, [10, 9])
  assert.equal(mid.kind, 'work')
  const after = session(d, 'upper', '2026-03-18')
  assert.deepEqual(row(after).targets, [12, 11, 10])
  assert.deepEqual(codes(after), ['RETURN_OK'])
  assert.equal(row(after).rampFactor, null)
  assert.equal(row(after).recalibrationAdvised, false)
})

test('біль: пауза без зміни постійних цілей; без підвищення й тестів', () => {
  const d0 = seasoned()
  let d = session(d0, 'upper', D)
  const fb = { 'band-row': { pain: true } }
  assert.ok(canReassess(d, d.history.at(-1)!.id))
  d = reassess(d, d.history.at(-1)!.id, fb, null)
  assert.equal(d.history.length, 1)
  assert.equal(row(d).painHold, true)
  assert.deepEqual(row(d).targets, row(d0).targets)
  assert.deepEqual(codes(d), ['PAIN_HOLD'])
  const plan = buildPlan(d, 'upper', 'full', '2026-04-05')
  assert.equal(plan.items.length, 0)
  assert.deepEqual(plan.excluded.find((x) => x.exerciseId === 'band-row'), { exerciseId: 'band-row', code: 'PAIN_PAUSED' })
})

test('оцінка: «важко», «втома», «техніка» не підвищують; «нормально» підвищує одразу; перерахунок ідемпотентний', () => {
  const d = session(seasoned(), 'upper', D)
  const id = d.history.at(-1)!.id
  const ok = reassess(d, id, { 'band-row': { difficulty: 'ok' } }, null)
  assert.deepEqual(row(ok).targets, [12, 11, 11])
  const hard = reassess(ok, id, { 'band-row': { difficulty: 'hard' } }, null)
  assert.deepEqual(row(hard).targets, [12, 11, 10])
  assert.deepEqual(codes(reassess(hard, id, {}, 'tired')), ['FATIGUE_HOLD'])
  assert.deepEqual(codes(reassess(d, id, { 'band-row': { technique: 'degraded' } }, null)), ['TECHNIQUE_HOLD'])
  const back = reassess(hard, id, {}, null)
  assert.deepEqual(row(back).targets, [12, 11, 10])
  assert.equal(back.decisions.length, d.decisions.length)
})

test('планка: крок секунд, порядок і межа', () => {
  let d = calibrate(withBands(), 'plank', 50, '2026-02-01')
  d = { ...d, exercises: { plank: { ...d.exercises.plank!, successes: 5, lastPerformed: '2026-02-27', lastCalibrationDate: '2026-02-20' } } }
  assert.deepEqual(d.exercises.plank!.targets, [30, 30, 30])
  d = session(session(d, 'lower', D), 'lower', addDays(D, 3))
  assert.deepEqual(d.exercises.plank!.targets, [35, 30, 30])
})

test('скорочене тренування ≤20 хв, пріоритетні вправи, відпочинок не урізається', () => {
  const d = calibrateDay(withBands(), 'upper', D)
  const full = buildPlan(d, 'upper', 'full', addDays(D, 20))
  const short = buildPlan(d, 'upper', 'short', addDays(D, 20))
  assert.ok(short.estimatedSec <= 20 * 60, String(short.estimatedSec))
  assert.ok(short.items.length >= 2 && short.items.length < full.items.length)
  assert.equal(short.items[0].exerciseId, 'pushup')
  assert.equal(short.items[0].restSec, 120)
  assert.equal(short.estimatedSec, estimateSec(short, 10))
})

test('тривалість повного тренування верху — близько 40 хвилин', () => {
  let d = calibrateDay(withBands(), 'upper', D)
  d = { ...d, exercises: Object.fromEntries(Object.entries(d.exercises).map(([k, s]) => [k, { ...s!, successes: 5, lastPerformed: addDays(D, 13) }])) }
  const min = buildPlan(d, 'upper', 'full', addDays(D, 15)).estimatedSec / 60
  assert.ok(min > 30 && min < 48, String(min))
})

test('перекалібрування під час перерваного тренування: старі підходи не рухають нову програму', () => {
  const d0 = seasoned()
  const w = play(createWorkout('w-x', buildPlan(d0, 'upper', 'full', D), 10, at(D)), (t) => t!, at(D)).w
  const changed = calibrate(d0, 'band-row', 17, D, { load: { variantId: 'band', bandId: 'b2', setupId: 'feet' } })
  const d = finalizeWorkout({ ...changed, active: w })
  assert.deepEqual(row(d).targets, row(changed).targets)
  assert.deepEqual(codes(d), ['NOT_ENOUGH_DATA'])
})
