/** Справжня програма: важче й менше повторень. Числа навмисно не закріплюються. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { EXERCISES, getExercise } from '../src/domain/catalog.ts'
import { harderAfter, startBandFor, suggestLoad, testCap } from '../src/domain/load.ts'
import { workingTargets } from '../src/engine/calibration.ts'
import { buildPlan } from '../src/engine/planner.ts'
import { emptyData } from '../src/storage/schema.ts'
import { seedBands } from '../src/domain/defaultBands.ts'
import type { Load } from '../src/domain/types.ts'
import { calibrate } from './fixtures.ts'

const curl = getExercise('band-curl'), pushup = getExercise('pushup')
const on = (bandId: string): Load => ({ variantId: 'band', bandId, setupId: 'under-feet' })
const seeded = () => seedBands(emptyData())
const bands = () => seeded().bands

test('жодна вправа на повторення не планує понад 15, основні — не понад 12', () => {
  for (const ex of EXERCISES.filter((e) => e.metric === 'reps' && e.startBand)) {
    assert.ok(ex.range[1] <= 15, ex.id)
    assert.ok(workingTargets(ex, 80, 'max').targets.every((t) => t <= 15), ex.id)
    if (ex.complexity === 'compound') assert.equal(ex.range[1], 12, ex.id)
  }
})

test('кожна рекомендована резинка існує; біцепс починається із зеленої', () => {
  const ids = bands().map((b) => b.id)
  for (const ex of EXERCISES) if (ex.startBand) assert.ok(ids.includes(ex.startBand), ex.id)
  assert.equal(suggestLoad(curl, bands())!.bandId, 'pb-45-green')
})

test('рекомендованої немає — найближча легша, а не важча', () => {
  const list = bands().map((b) => (b.id === 'pb-45-green' ? { ...b, status: 'unavailable' as const } : b))
  assert.equal(startBandFor(curl, list)!.id, 'pb-32-purple')
})

test('80 на чорній → одразу зелена; 30 на фіолетовій → зелена; трохи забагато → сусідня', () => {
  assert.equal(harderAfter(curl, on('pb-22-black'), bands(), 80)!.bandId, 'pb-45-green')
  assert.equal(harderAfter(curl, on('pb-32-purple'), bands(), 30)!.bandId, 'pb-45-green')
  assert.equal(harderAfter(curl, on('pb-22-black'), bands(), 20)!.bandId, 'pb-32-purple')
  assert.equal(harderAfter(curl, on('pb-45-green'), bands(), 80), null)
})

test('25 віджимань → ціль 12 і тест із резинкою за спиною', () => {
  const d = calibrate(seeded(), 'pushup', 25, '2026-12-31')
  const s = d.exercises.pushup!
  assert.deepEqual(s.targets, [12, 12, 12])
  assert.equal(testCap(pushup), 24)
  assert.deepEqual(s.pendingTest!.load, { variantId: 'banded', bandId: 'pb-22-black', setupId: 'upper-back' })
})

test('стара збережена ціль 15 у плані обрізається до нової межі', () => {
  const d = calibrate(seeded(), 'pushup', 25, '2026-12-31')
  d.exercises.pushup = { ...d.exercises.pushup!, targets: [15, 15, 15], pendingTest: null }
  const item = buildPlan(d, 'upper', 'full', '2026-12-31').items[0]
  assert.ok(item.targets.length && item.targets.every((t) => t === 12))
})

test('жим однією рукою починається з легшої резинки, ніж двома', () => {
  const press = getExercise('band-press')
  assert.equal(startBandFor(press, bands())!.id, 'pb-22-black')
  assert.equal(startBandFor(press, bands(), 'under-one-foot-single-arm')!.id, 'pb-13-red')
})
