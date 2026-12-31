import test from 'node:test'
import assert from 'node:assert/strict'
import { getExercise } from '../src/domain/catalog.ts'
import { stepLoad, suggestLoad } from '../src/domain/load.ts'
import { workingTargets } from '../src/engine/calibration.ts'
import { buildPlan } from '../src/engine/planner.ts'
import { emptyData } from '../src/storage/schema.ts'
import { calibrate, record, withBands, pinProgram } from './fixtures.ts'

pinProgram()

const pushup = getExercise('pushup'), row = getExercise('band-row'), plank = getExercise('plank')

test('порожній профіль не містить вигаданих даних і не складає програму', () => {
  const d = emptyData()
  assert.deepEqual([d.bands.length, d.calibrations.length, Object.keys(d.exercises).length], [0, 0, 0])
  const plan = buildPlan(d, 'upper', 'full', '2026-03-02')
  assert.equal(plan.items.length, 0)
  assert.ok(plan.excluded.every((x) => x.code === 'UNCALIBRATED'))
})

test('робоче навантаження ≈70% з накопиченням втоми', () => {
  assert.deepEqual(workingTargets(pushup, 17, 'max').targets, [11, 10, 9])
  assert.equal(workingTargets(pushup, 17, 'max').fit, 'ok')
})

test('субмаксимальний тест має вищий коефіцієнт, погана техніка — обережніший', () => {
  assert.equal(workingTargets(pushup, 14, 'submax').targets[0], 11)
  assert.equal(workingTargets(pushup, 14, 'max', 'degraded').targets[0], 8)
})

test('результат поза діапазоном не примушує до невиконуваних повторень', () => {
  const hard = workingTargets(pushup, 5, 'max')
  assert.equal(hard.fit, 'too-hard')
  assert.ok(hard.targets.every((t) => t <= 5 && t < pushup.range[0]))
  const zero = workingTargets(pushup, 1, 'max')
  assert.deepEqual(zero.targets, [1, 1, 1])
  const easy = workingTargets(pushup, 40, 'max')
  assert.equal(easy.fit, 'too-easy')
  assert.deepEqual(easy.targets, [15, 15, 15])
})

test('планка рахується в секундах окремою логікою', () => {
  const r = workingTargets(plank, 62, 'max')
  assert.deepEqual(r.targets, [35, 35, 35])
  assert.deepEqual(workingTargets(plank, 200, 'max').targets, [60, 60, 60])
})

test('часткове калібрування: у план потрапляють лише відкалібровані вправи', () => {
  const d = calibrate(withBands(), 'band-row', 18, '2026-03-02')
  const plan = buildPlan(d, 'upper', 'full', '2026-03-03')
  assert.deepEqual(plan.items.map((i) => i.exerciseId), ['band-row'])
  assert.equal(plan.excluded.length, 5)
})

test('кожна вправа тримає власну резинку', () => {
  let d = withBands()
  d = calibrate(d, 'band-row', 18, '2026-03-02', { load: { variantId: 'band', bandId: 'b3', setupId: 'feet' } })
  d = calibrate(d, 'band-curl', 18, '2026-03-02', { load: { variantId: 'band', bandId: 'b1', setupId: 'under-feet' } })
  assert.equal(d.exercises['band-row']!.load.bandId, 'b3')
  assert.equal(d.exercises['band-curl']!.load.bandId, 'b1')
})

test('той самий запис калібрування не дублюється', () => {
  const d = calibrate(withBands(), 'band-row', 18, '2026-03-02')
  const same = d.calibrations[0]
  assert.equal(calibrate(d, 'band-row', 18, '2026-03-02').calibrations.length, 2)
  assert.equal(record(d, 'band-row', 1, '2026-03-02').id === same.id, false)
})

test('щаблі складності: спершу резинка, потім варіант; стартова пропозиція консервативна', () => {
  const d = withBands()
  assert.equal(suggestLoad(row, d.bands)!.bandId, 'b1')
  assert.equal(stepLoad(row, { variantId: 'band', bandId: 'b1', setupId: 'feet' }, d.bands, 'heavier')!.bandId, 'b2')
  assert.equal(stepLoad(row, { variantId: 'band', bandId: 'b3', setupId: 'feet' }, d.bands, 'heavier'), null)
  assert.equal(stepLoad(pushup, { variantId: 'standard', bandId: null, setupId: 'none' }, d.bands, 'heavier')!.variantId, 'decline')
  assert.deepEqual(stepLoad(pushup, { variantId: 'decline', bandId: null, setupId: 'none' }, d.bands, 'heavier'), { variantId: 'banded', bandId: 'b1', setupId: 'upper-back' })
  assert.equal(stepLoad(pushup, { variantId: 'standard', bandId: null, setupId: 'none' }, d.bands, 'lighter')!.variantId, 'knees')
})

test('недоступна резинка вимагає калібрування замість мовчазної заміни', () => {
  let d = calibrate(withBands(), 'band-row', 18, '2026-03-02')
  d = { ...d, bands: d.bands.map((b) => (b.id === 'b1' ? { ...b, status: 'unavailable' as const } : b)) }
  const plan = buildPlan(d, 'upper', 'full', '2026-03-03')
  assert.deepEqual(plan.excluded.find((x) => x.exerciseId === 'band-row'), { exerciseId: 'band-row', code: 'BAND_UNAVAILABLE' })
})

test('тест із запасом і фактичний максимум розрізняються: різні цілі та порівнюваність', async () => {
  const { isComparableMax } = await import('../src/engine/calibration.ts')
  assert.ok(workingTargets(pushup, 14, 'submax').targets[0] > workingTargets(pushup, 14, 'max').targets[0]) // запас у результаті компенсується вищим коефіцієнтом
  const cond = { fullRom: true, controlledTempo: true, rested: true }
  assert.equal(isComparableMax({ technique: 'good', conditions: cond, testType: 'max' }), true)
  assert.equal(isComparableMax({ technique: 'good', conditions: cond, testType: 'submax' }), false)
})
