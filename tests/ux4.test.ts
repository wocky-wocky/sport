/** UX.4: односторонні вправи на прикладі одноручного жиму (спосіб не затверджений). */
import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { ActiveWorkout, AppData, Load, Side } from '../src/domain/types.ts'
import { EXERCISES, getExercise } from '../src/domain/catalog.ts'
import { addDays } from '../src/domain/dates.ts'
import { CONFIG } from '../src/domain/config.ts'
import { PREVIEW, allowedSetups, isLoadAllowed } from '../src/domain/availability.ts'
import { isHarder, loadKey, stepLoad, suggestLoad } from '../src/domain/load.ts'
import { guideFor, isComplete, isUnilateral, sidesValue, weakerSide } from '../src/domain/sides.ts'
import { applyCalibration, comparableMaxes, recentWorkSuccess } from '../src/engine/calibration.ts'
import { buildPlan, estimateSec, nextTest } from '../src/engine/planner.ts'
import { exerciseSeries, muscleLoad, summary } from '../src/engine/stats.ts'
import { createWorkout, currentItem, reduce, setKey, sideOf, stepKey, targetOf, type WorkoutEvent } from '../src/workout/machine.ts'
import { cuesFor } from '../src/workout/cues.ts'
import { finalizeWorkout, reassess } from '../src/workout/finalize.ts'
import { resolveMedia } from '../src/media/adapter.ts'
import { MEDIA } from '../src/media/manifest.ts'
import { MemoryBackend } from '../src/storage/backend.ts'
import { Repo, type KeyStore } from '../src/storage/repo.ts'
import { buildBackup, parseBackup } from '../src/storage/backup.ts'
import { validateData } from '../src/storage/validate.ts'
import { SCHEMA_VERSION } from '../src/storage/schema.ts'
import { migrateV4, upgrade } from '../src/storage/migrate.ts'
import { at, calibrate, record, session, withBands, pinProgram } from './fixtures.ts'

pinProgram()

const D = '2026-03-02'
const SETUP = 'under-one-foot-single-arm'
const UNI = (bandId = 'b1'): Load => ({ variantId: 'band', bandId, setupId: SETUP })
const BI = (bandId = 'b1', setupId = 'under-feet'): Load => ({ variantId: 'band', bandId, setupId })
const press = getExercise('band-press')
const state = (d: AppData) => d.exercises['band-press']!
const lastCode = (d: AppData) => d.decisions.filter((x) => x.exerciseId === 'band-press').at(-1)!.code

// більшість сценаріїв — у режимі попереднього перегляду; тести гейта вимикають його самі
beforeEach(() => { PREVIEW.unapproved = true })

const test_ = (d: AppData, left: number, right: number, date = D, load = UNI()) => {
  const r = record(d, 'band-press', Math.min(left, right), date, { load })
  return applyCalibration(d, { ...r, sides: { left, right } })
}
/** Лише одноручний жим, поза адаптацією — щоб тренування складалося з однієї вправи. */
const ready = (left = 14, right = 16): AppData => {
  const d = test_(withBands(), left, right, '2026-02-20')
  return { ...d, exercises: { 'band-press': { ...state(d), startDate: '2026-01-01', successes: 5, lastPerformed: '2026-02-27', lastCalibrationDate: '2026-02-20' } } }
}

/** Керування одним тренуванням. */
function run(d: AppData, date = D, mode: 'full' | 'short' = 'full') {
  let now = at(date)
  let w: ActiveWorkout = createWorkout(`w-${date}`, buildPlan(d, 'upper', mode, date), 10, now)
  const api = {
    get w() { return w },
    get now() { return now },
    send(e: WorkoutEvent, ms = 1000) { now += ms; w = reduce(w, e, now); return w },
    /** Тіки раз на секунду — як у видимому застосунку. */
    wait(sec: number, visible = true) { for (let i = 0; i < sec; i++) api.send({ type: 'TICK', visible }) },
    /** Дійти до першого підходу. */
    begin() { api.send({ type: 'WARMUP_DONE' }); api.send({ type: 'READY' }); return w },
    done(value: number) { return api.send({ type: 'COMPLETE_SET', key: stepKey(w), value }) },
    skipSide() { return api.send({ type: 'SKIP_SIDE', key: stepKey(w) }) },
    /** Підхід обома сторонами; після нього триває відпочинок. */
    set(first: number, second: number) { api.done(first); api.send({ type: 'READY' }); return api.done(second) },
    rest() { return api.send({ type: 'SKIP_REST', key: setKey(w) }) },
    /** Усі підходи вправи з тими самими значеннями (null — ціль). */
    all(first: number | null = null, second: number | null = null) {
      api.begin()
      while (w.phase !== 'completed') {
        if (w.phase === 'rest') api.rest()
        else { const t = targetOf(w)!; api.set(first ?? t, second ?? t) }
      }
      return api.finish()
    },
    finish() { return finalizeWorkout({ ...d, active: w }) },
  }
  return api
}

// ── гейт: спосіб не затверджений ──
test('гейт: незатверджений спосіб не пропонується ніде', (t) => {
  const setup = press.setups.find((s) => s.id === SETUP)!
  setup.unapproved = true; t.after(() => { delete setup.unapproved })
  const d = ready()
  PREVIEW.unapproved = false
  assert.deepEqual(allowedSetups(press, press.variants[0]).map((s) => s.id), ['under-feet', 'under-one-foot'])
  assert.equal(isLoadAllowed(press, UNI()), false)
  assert.equal(suggestLoad(press, d.bands)!.setupId, 'under-feet')
  assert.equal(stepLoad(press, UNI(), d.bands, 'heavier'), null)
  const plan = buildPlan(d, 'upper', 'full', D)
  assert.equal(plan.items.length, 0)
  assert.equal(plan.excluded.find((x) => x.exerciseId === 'band-press')!.code, 'VARIANT_HIDDEN')
  assert.equal(nextTest(d, '2026-05-01'), null)
  // дані та історія лишаються цілими й проходять перевірку
  assert.ok(validateData(d).ok)
  assert.equal(exerciseSeries(d, 'band-press').length, 1)
})
test('гейт: навіть у перегляді типовим лишається двосторонній спосіб', () => {
  assert.equal(suggestLoad(press, withBands().bands)!.setupId, 'under-feet')
})
test('каталог: односторонніх способів один, затверджений, лише для вправи на повторення, із власною технікою', () => {
  const list = EXERCISES.flatMap((e) => e.setups.filter((s) => s.unilateral).map((s) => ({ e, s })))
  assert.deepEqual(list.map((x) => `${x.e.id}/${x.s.id}`), [`band-press/${SETUP}`])
  assert.ok(list.every((x) => !x.s.unapproved && x.e.metric === 'reps' && x.s.guide && x.s.sideHint))
  assert.notDeepEqual(guideFor(press, UNI()).technique, press.technique)
  assert.deepEqual(guideFor(press, BI()).technique, press.technique)
})
test('медіа: одноручний має ролик для кожної руки, двосторонній — ні', () => {
  assert.deepEqual(MEDIA.filter((m) => m.exerciseId === 'band-press' && m.approved).map((m) => m.sourceId), ['press_single'])
  for (const side of ['left', 'right'] as const) {
    const m = resolveMedia('band-press', UNI(), '/', undefined, { side })
    assert.ok(m.kind === 'video' && m.src.includes(`press_single-${side}`))
  }
})

// ── незіставність із двостороннім ──
test('різні способи — різні ключі, і жоден не «важчий» за інший', () => {
  const bands = withBands().bands
  assert.notEqual(loadKey(UNI()), loadKey(BI('b1', 'under-one-foot')))
  assert.equal(isHarder(press, BI('b1'), UNI('b3'), bands), false)
  assert.equal(isHarder(press, UNI('b1'), BI('b3'), bands), false)
  assert.equal(isHarder(press, UNI('b1'), UNI('b2'), bands), true)
  assert.equal(stepLoad(press, UNI('b1'), bands, 'heavier')!.setupId, SETUP)
})
test('перехід на одноручний із важчою резинкою — нове калібрування, а не невдалий тест важчого', () => {
  let d = calibrate(withBands(), 'band-press', 14, '2026-02-01', { load: BI('b1') })
  d = { ...d, exercises: { ...d.exercises, 'band-press': { ...state(d), heavierBlockedUntil: '2026-04-01', restBonusSec: 30 } } }
  // 5 повторень — нижче діапазону: для тесту важчого це була б відмова
  d = test_(d, 5, 6, D, UNI('b2'))
  assert.equal(state(d).load.setupId, SETUP)
  assert.deepEqual([state(d).heavierBlockedUntil, state(d).restBonusSec], [null, 0])
  assert.equal(d.decisions.some((x) => x.code.startsWith('HEAVIER')), false)
  assert.ok(d.decisions.some((x) => x.code === 'CALIBRATED'))
})
test('повернення на двосторонній: цілі рахуються заново, обмеження приросту не переноситься', () => {
  let d = test_(withBands(), 8, 8)
  d = calibrate(d, 'band-press', 17, addDays(D, 1), { load: BI() })
  assert.equal(state(d).targets[0], 11)
})
test('старі двосторонні результати не потрапляють у порівняння одноручного', () => {
  let d = calibrate(withBands(), 'band-press', 20, '2026-02-01', { load: BI('b1', 'under-one-foot') })
  d = test_(d, 10, 11)
  assert.equal(comparableMaxes(d, 'band-press', loadKey(UNI())).length, 1)
  const r = record(d, 'band-press', 10, addDays(D, 31), { load: UNI(), testType: 'monthly' })
  d = applyCalibration(d, { ...r, sides: { left: 10, right: 12 } })
  assert.equal(lastCode(d), 'CONTROL_CONFIRMED')
  const series = exerciseSeries(d, 'band-press')
  assert.deepEqual(series.map((s) => [s.load.setupId, s.testBest!.value]).sort(), [['under-one-foot', 20], [SETUP, 10]])
})

// ── калібрування сторін і прогресія за слабшою ──
test('калібрування: цілі від слабшої сторони, обидві збережені', () => {
  const d = test_(withBands(), 16, 12)
  assert.deepEqual(d.calibrations[0].sides, { left: 16, right: 12 })
  assert.equal(d.calibrations[0].value, 12)
  assert.deepEqual(state(d).targets, [8, 7, 6])
  assert.equal(exerciseSeries(d, 'band-press')[0].testBest!.note, 'Л\u00a016 · П\u00a012')
})
test('починають зі слабшої сторони за найсвіжішим результатом, де сторони різнилися', () => {
  assert.equal(weakerSide(withBands(), 'band-press', UNI()), 'left')
  const weakRight = ready(16, 14)
  assert.equal(weakerSide(weakRight, 'band-press', UNI()), 'right')
  assert.equal(buildPlan(weakRight, 'upper', 'full', D).items[0].firstSide, 'right')
  // рівні підходи не стирають відомої різниці
  const even = run(weakRight).all()
  assert.equal(weakerSide(even, 'band-press', UNI()), 'right')
  // пізніший підхід зі слабшою лівою (першою тут є права)
  const flipped = run(even, addDays(D, 3))
  flipped.begin()
  const t = targetOf(flipped.w)!
  flipped.set(t, t - 2)
  flipped.send({ type: 'FINISH' })
  assert.equal(weakerSide(flipped.finish(), 'band-press', UNI()), 'left')
})
test('двостороння вправа не має сторін у плані', () => {
  const d = calibrate(withBands(), 'band-press', 14, D, { load: BI() })
  assert.equal('firstSide' in buildPlan(d, 'upper', 'full', D).items[0], false)
})
test('значення підходу — слабша сторона; без однієї — 0', () => {
  assert.equal(sidesValue({ left: 9, right: 12 }), 9)
  assert.equal(sidesValue({ left: 9, right: null }), 0)
})
test('прогресія: обидві сторони на цілі двічі поспіль — +1', () => {
  const a = run(ready()).all()
  assert.equal(lastCode(a), 'SUCCESS_WAIT')
  const b = run(a, addDays(D, 3)).all()
  assert.equal(lastCode(b), 'INCREASE_TARGET')
  assert.equal(state(b).targets.reduce((x, y) => x + y), state(a).targets.reduce((x, y) => x + y) + 1)
})
test('прогресія: сильніша сторона не компенсує слабшу', () => {
  const d = ready()
  const r = run(d)
  r.begin()
  while (r.w.phase !== 'completed') {
    if (r.w.phase === 'rest') r.rest()
    else { const t = targetOf(r.w)!; r.set(t - 1, t + 3) }
  }
  const out = r.finish()
  assert.deepEqual(state(out).targets, state(d).targets)
  assert.equal(lastCode(out), 'SINGLE_FAIL_HOLD')
  const set = out.history[0].sets[0]
  assert.equal(set.value, set.target! - 1)
})

// ── перебіг підходу ──
test('перебіг: перша сторона → зміна → друга → повний відпочинок', () => {
  const r = run(ready())
  r.begin()
  const rest = currentItem(r.w).restSec
  assert.equal(sideOf(r.w), 'left')
  r.done(9)
  assert.deepEqual([r.w.phase, r.w.results.length, r.w.timerSec, sideOf(r.w)], ['sideSwitch', 0, CONFIG.timing.sideSwitchSec, 'right'])
  r.wait(CONFIG.timing.sideSwitchSec)
  assert.equal(r.w.phase, 'activeSet', 'перехід автоматичний')
  r.done(10)
  assert.deepEqual([r.w.phase, r.w.timerSec, r.w.results.length, r.w.setIndex], ['rest', rest, 1, 1])
  assert.deepEqual(r.w.results[0].sides, { left: 9, right: 10 })
  assert.equal(r.w.sideDone, null)
  r.wait(rest)
  assert.deepEqual([r.w.phase, sideOf(r.w)], ['activeSet', 'left'])
})
test('перебіг: слабша права — починають із правої', () => {
  const r = run(ready(16, 14))
  r.begin()
  r.set(9, 10)
  assert.deepEqual(r.w.results[0].sides, { left: 10, right: 9 })
})
test('«Готовий» під час зміни сторони починає одразу', () => {
  const r = run(ready()); r.begin(); r.done(9)
  r.send({ type: 'READY' })
  assert.deepEqual([r.w.phase, sideOf(r.w)], ['activeSet', 'right'])
})
test('подвійний тап не зараховує другу сторону', () => {
  const r = run(ready()); r.begin()
  const first = stepKey(r.w)
  r.done(9)
  r.send({ type: 'COMPLETE_SET', key: first, value: 9 })
  assert.equal(r.w.phase, 'sideSwitch')
  r.send({ type: 'READY' })
  r.send({ type: 'COMPLETE_SET', key: first, value: 9 }, 100)
  assert.deepEqual([r.w.phase, r.w.results.length], ['activeSet', 0])
})
test('фон під час зміни сторони: друга сторона не стартує сама', () => {
  const r = run(ready()); r.begin(); r.done(9)
  r.send({ type: 'TICK', visible: true }, 60000)
  assert.deepEqual([r.w.phase, r.w.deadline], ['sideSwitch', null])
  r.send({ type: 'READY' })
  assert.equal(r.w.phase, 'activeSet')
})
test('пауза зсуває відлік, переривання вимагає підтвердження', () => {
  const r = run(ready()); r.begin(); r.done(9)
  r.send({ type: 'PAUSE' }); const left = r.w.deadline! - r.now
  r.send({ type: 'RESUME' }, 30000)
  assert.equal(r.w.deadline! - r.now, left)
  r.send({ type: 'INTERRUPT' }); r.send({ type: 'CONTINUE' }, 100000)
  assert.deepEqual([r.w.phase, r.w.deadline, r.w.sideDone], ['sideSwitch', null, { left: 9 }])
})
test('перезавантаження між сторонами: стан проходить перевірку й продовжується', () => {
  const d = ready()
  const r = run(d); r.begin(); r.done(9)
  const checked = validateData(JSON.parse(JSON.stringify({ ...d, active: r.w })))
  assert.ok(checked.ok)
  let w = reduce(checked.data.active!, { type: 'READY' }, r.now + 1000)
  w = reduce(w, { type: 'COMPLETE_SET', key: stepKey(w), value: 8 }, r.now + 2000)
  assert.deepEqual(w.results[0].sides, { left: 9, right: 8 })
})
test('сигнали: відлік останніх секунд і старт другої сторони', () => {
  const r = run(ready()); r.begin(); r.done(9)
  const cues: string[] = []
  let prev = r.w, prevNow = r.now
  while (r.w.phase === 'sideSwitch') { r.wait(1); cues.push(...cuesFor(prev, r.w, prevNow, r.now)); prev = r.w; prevNow = r.now }
  assert.deepEqual(cues, ['tick', 'tick', 'tick', 'restDone'])
})
test('двостороння вправа: ключ дії та перебіг без змін', () => {
  const d = calibrate(withBands(), 'band-press', 14, D, { load: BI() })
  const r = run(d); r.begin()
  assert.equal(stepKey(r.w), setKey(r.w))
  r.skipSide()
  assert.equal(r.w.phase, 'activeSet')
  r.done(9)
  assert.deepEqual([r.w.phase, 'sides' in r.w.results[0], 'sideDone' in r.w], ['rest', false, false])
})

// ── пропуск сторони ──
for (const [name, act, sides] of [
  ['першої', (r: ReturnType<typeof run>) => { r.skipSide(); r.send({ type: 'READY' }); r.done(9) }, { left: null, right: 9 }],
  ['другої на екрані зміни', (r: ReturnType<typeof run>) => { r.done(9); r.skipSide() }, { left: 9, right: null }],
  ['другої під час підходу', (r: ReturnType<typeof run>) => { r.done(9); r.send({ type: 'READY' }); r.skipSide() }, { left: 9, right: null }],
  ['обох', (r: ReturnType<typeof run>) => { r.skipSide(); r.skipSide() }, { left: null, right: null }],
] as const) {
  test(`пропуск ${name} сторони: підхід записано, але не зараховано`, () => {
    const d = ready()
    const r = run(d); r.begin(); act(r)
    assert.deepEqual([r.w.phase, r.w.setIndex], ['rest', 1])
    assert.deepEqual([r.w.results[0].sides, r.w.results[0].value, isComplete(r.w.results[0])], [sides, 0, false])
    r.send({ type: 'FINISH' })
    const out = r.finish()
    assert.deepEqual(state(out).targets, state(d).targets)
    assert.equal(state(out).failStreak, 0)
    if (sides.left != null || sides.right != null) {
      assert.equal(lastCode(out), 'SIDE_SKIPPED_HOLD')
      assert.equal(out.history[0].status, 'partial')
      assert.equal(state(out).lastPerformed, D)
    } else assert.equal(out.history.length, 0, 'нічого не виконано — тренування не записується')
    assert.ok(validateData(out).ok)
  })
}
test('пропущена сторона в одному з підходів: інші підходи не підвищують цілі', () => {
  const d = { ...ready() }
  d.exercises = { 'band-press': { ...state(d), successStreak: 1 } }
  const r = run(d); r.begin()
  while (r.w.phase !== 'completed') {
    if (r.w.phase === 'rest') r.rest()
    else if (r.w.setIndex === 1) { r.done(targetOf(r.w)!); r.skipSide() }
    else { const t = targetOf(r.w)!; r.set(t, t) }
  }
  const out = r.finish()
  assert.deepEqual([lastCode(out), state(out).targets, out.history[0].status], ['SIDE_SKIPPED_HOLD', state(d).targets, 'partial'])
  assert.equal(recentWorkSuccess(out, 'band-press', loadKey(UNI())), null)
  assert.equal(summary(out, D).monthSets, 2)
  assert.equal(exerciseSeries(out, 'band-press')[0].work.length, 1)
})
test('незараховані підходи не дають м’язового навантаження', () => {
  const r = run(ready()); r.begin(); r.done(9); r.skipSide(); r.send({ type: 'FINISH' })
  assert.deepEqual(muscleLoad(r.finish(), D, D), {})
})

// ── біль, пропуск вправи, дострокове завершення ──
const upToStage = {
  'на першій стороні': (_: ReturnType<typeof run>) => {},
  'під час зміни': (r: ReturnType<typeof run>) => { r.done(9) },
  'на другій стороні': (r: ReturnType<typeof run>) => { r.done(9); r.send({ type: 'READY' }) },
  'під час відпочинку': (r: ReturnType<typeof run>) => { r.set(9, 9) },
}
for (const [name, stage] of Object.entries(upToStage)) {
  test(`біль ${name}: пауза для всієї вправи, виконане збережено`, () => {
    const r = run(ready()); r.begin(); stage(r)
    r.send({ type: 'SKIP_EXERCISE', exerciseId: 'band-press', pain: true })
    assert.equal(r.w.phase, 'completed')
    const out = r.finish()
    assert.equal(state(out).painHold, true)
    assert.equal(buildPlan(out, 'upper', 'full', addDays(D, 3)).items.length, 0)
    const sets = out.history[0].sets
    assert.deepEqual(sets.map((s) => s.sides), name === 'на першій стороні' ? [] : name === 'під час відпочинку' ? [{ left: 9, right: 9 }] : [{ left: 9, right: null }])
    assert.ok(validateData(out).ok)
  })
  test(`дострокове завершення ${name}: виконане збережено, прогресу нема`, () => {
    const d = ready()
    const r = run(d); r.begin(); stage(r)
    r.send({ type: 'FINISH' })
    const out = r.finish()
    assert.equal(r.w.sideDone ?? null, null)
    assert.deepEqual(out.exercises['band-press']!.targets, state(d).targets)
    assert.equal(out.history.length, name === 'на першій стороні' ? 0 : 1)
    assert.ok(validateData(out).ok)
  })
}
test('пропуск вправи між сторонами не губить виконану сторону й не переносить її в наступну вправу', () => {
  let d = ready()
  d = calibrate(d, 'band-curl', 14, '2026-02-20')
  const r = run(d)
  r.begin()
  assert.equal(currentItem(r.w).exerciseId, 'band-press')
  r.done(9)
  r.send({ type: 'SKIP_EXERCISE', exerciseId: 'band-press', pain: false })
  assert.deepEqual([r.w.phase, r.w.itemIndex, r.w.sideDone, r.w.results.map((x) => x.sides)], ['transition', 1, null, [{ left: 9, right: null }]])
  assert.equal(r.w.feedback['band-press']?.skipped, undefined)
})
test('біль, повідомлений на підсумку, перераховується ідемпотентно', () => {
  const out = run(ready()).all()
  const id = out.history[0].id
  const pain = reassess(out, id, { 'band-press': { pain: true } }, null)
  assert.equal(state(pain).painHold, true)
  assert.deepEqual(reassess(pain, id, {}, null).exercises, out.exercises)
})

// ── тест у тренуванні ──
const monthly = () => {
  const d = ready()
  return { ...d, exercises: { 'band-press': { ...state(d), lastCalibrationDate: '2026-01-20' } } }
}
test('тест: сторони по черзі, перехід лише за підтвердженням, цілі не піднімаються', () => {
  const d = monthly()
  const r = run(d); r.begin()
  assert.deepEqual([currentItem(r.w).kind, currentItem(r.w).firstSide], ['test', 'left'])
  r.done(0)
  assert.equal(r.w.phase, 'activeSet', 'тест не приймає нуль')
  r.done(15)
  r.wait(60)
  assert.deepEqual([r.w.phase, r.w.deadline], ['sideSwitch', null])
  r.skipSide()
  assert.equal(r.w.phase, 'sideSwitch', 'у тесті сторону окремо не пропускають')
  r.send({ type: 'READY' }); r.done(17)
  const out = r.finish()
  const c = out.calibrations.at(-1)!
  assert.deepEqual([c.value, c.sides, c.testType], [15, { left: 15, right: 17 }, 'monthly'])
  assert.deepEqual(state(out).targets, state(d).targets)
  assert.ok(validateData(out).ok)
})
for (const [name, pain] of [['пропуск вправи', false], ['біль', true]] as const) {
  test(`тест, перерваний після першої сторони (${name}): калібрування не створюється`, () => {
    const d = monthly()
    const r = run(d); r.begin(); r.done(15)
    r.send({ type: 'SKIP_EXERCISE', exerciseId: 'band-press', pain })
    const out = r.finish()
    assert.equal(out.calibrations.length, d.calibrations.length)
    assert.deepEqual(out.history[0].sets.map((s) => s.sides), [{ left: 15, right: null }])
    assert.equal(state(out).painHold, pain)
    assert.equal(lastCode(out), pain ? 'PAIN_HOLD' : 'TEST_SKIPPED')
    if (!pain) assert.ok(state(out).testPostponedUntil)
  })
}

// ── тривалість ──
test('тривалість: 3×10 повторень додають 3 × (40 + 12) = 156 с', () => {
  const item = (load: Load) => ({ ...buildPlan(ready(), 'upper', 'full', D).items[0], load, targets: [10, 10, 10] })
  const sec = (load: Load) => estimateSec({ warmupSec: 300, items: [item(load)] })
  assert.equal(sec(UNI()) - sec(BI()), 156)
})
test('тривалість тесту враховує обидві сторони', () => {
  const plan = buildPlan(monthly(), 'upper', 'full', D)
  const bi = { ...plan, items: [{ ...plan.items[0], load: BI() }] }
  assert.equal(estimateSec(plan) - estimateSec(bi), press.range[1] * press.secPerRep + CONFIG.timing.sideSwitchSec)
})
test('скорочене тренування з одноручним жимом укладається в межу', () => {
  let d = test_(withBands(), 14, 15, '2026-02-20')
  for (const [id, v] of [['pushup', 14], ['band-row', 17], ['band-pullapart', 20], ['band-curl', 15], ['band-triceps', 15]] as const) d = calibrate(d, id, v, '2026-02-20')
  const plan = buildPlan(d, 'upper', 'short', D)
  assert.ok(plan.estimatedSec <= CONFIG.timing.shortMaxSec, String(plan.estimatedSec))
  assert.ok(buildPlan(d, 'upper', 'full', D).estimatedSec > plan.estimatedSec)
})
test('тривалість тренування в історії — фактичний час разом зі зміною сторін', () => {
  const r = run(ready()); r.begin(); r.done(9); r.wait(12); r.done(9); r.send({ type: 'FINISH' })
  assert.equal(r.finish().history[0].durationSec, Math.round((r.now - at(D)) / 1000))
})

// ── схема, експорт, імпорт, міграція ──
class Keys implements KeyStore {
  m = new Map<string, string>()
  getItem(k: string) { return this.m.get(k) ?? null }
  setItem(k: string, v: string) { this.m.set(k, v) }
  removeItem(k: string) { this.m.delete(k) }
}
const v4 = () => JSON.parse(readFileSync(new URL('./data-v4.json', import.meta.url), 'utf8'))

test('міграція v4 → v5 змінює лише версію', () => {
  const raw = v4()
  assert.equal(raw.schemaVersion, 4)
  assert.equal(SCHEMA_VERSION, 5)
  const checked = validateData(upgrade(raw))
  assert.ok(checked.ok, checked.ok ? '' : checked.errors.join())
  assert.deepEqual(checked.data, { ...raw, schemaVersion: 5 })
  assert.deepEqual(migrateV4(raw), { ...raw, schemaVersion: 5 })
})
test('міграція в репозиторії: копія v4, активне тренування продовжується', async () => {
  const b = new MemoryBackend(); b.value = v4()
  const repo = new Repo(b, new Keys())
  const loaded = await repo.load()
  assert.equal(loaded.status, 'ok')
  assert.deepEqual(b.stashed.get('before-upgrade-v4'), v4())
  const w = repo.data.active!
  assert.equal(w.phase, 'rest')
  const next = reduce(w, { type: 'SKIP_REST', key: setKey(w) }, w.lastTickAt + 1000)
  assert.equal(next.phase, 'activeSet')
})
test('міграція: старий результат «під однією стопою» лишається двостороннім і окремим', () => {
  const data = validateData(upgrade(v4()))
  assert.ok(data.ok)
  const old = data.data.calibrations.find((c) => c.load.setupId === 'under-one-foot' && c.exerciseId === 'band-press')!
  assert.equal(isUnilateral('band-press', old.load), false)
  assert.equal(old.sides, undefined)
  const d = test_(data.data, 10, 11, '2026-02-20', UNI(old.load.bandId!))
  assert.equal(comparableMaxes(d, 'band-press', loadKey(UNI(old.load.bandId!))).length, 1)
})
test('копія v4 імпортується', () => {
  const parsed = parseBackup(JSON.stringify({ format: 'sport-backup', version: 4, exportedAt: '2026-02-12T00:00:00Z', data: v4(), photos: [] }))
  assert.ok(parsed.ok && parsed.data.schemaVersion === 5)
})
test('експорт → імпорт зберігає сторони, пропуски й тренування між сторонами', async () => {
  let d = run(ready()).all()
  const r = run(d, addDays(D, 3)); r.begin(); r.done(9); r.skipSide(); r.rest(); r.done(8)
  d = { ...d, active: r.w }
  const parsed = parseBackup(JSON.stringify(await buildBackup(d, new MemoryBackend(), false)))
  assert.ok(parsed.ok, parsed.ok ? '' : parsed.error)
  assert.deepEqual(parsed.data, JSON.parse(JSON.stringify(d)))
  assert.deepEqual(parsed.data.active!.sideDone, r.w.sideDone)
})
for (const [name, spoil] of [
  ['одностороннє калібрування без сторін', (d: AppData) => ({ ...d, calibrations: d.calibrations.map(({ sides: _, ...c }) => c) })],
  ['двосторонній запис зі сторонами', (d: AppData) => ({ ...d, calibrations: d.calibrations.map((c) => ({ ...c, load: BI() })) })],
  ['значення не від слабшої сторони', (d: AppData) => ({ ...d, calibrations: d.calibrations.map((c) => ({ ...c, value: 16 })) })],
  ['тест без однієї сторони', (d: AppData) => ({ ...d, calibrations: d.calibrations.map((c) => ({ ...c, sides: { left: 14, right: null } as unknown as Record<Side, number> })) })],
  ['від’ємні повторення сторони', (d: AppData) => ({ ...d, calibrations: d.calibrations.map((c) => ({ ...c, value: -1, sides: { left: -1, right: 3 } })) })],
  ['підхід без сторін', (d: AppData) => ({ ...d, history: run(d).all().history.map((h) => ({ ...h, sets: h.sets.map(({ sides: _, ...s }) => s) })) })],
] as const) {
  test(`імпорт відхиляє: ${name}`, () => {
    const d = ready()
    assert.ok(validateData(d).ok)
    assert.equal(validateData(spoil(d)).ok, false)
  })
}
test('легасі-записи без навантажень поточних вправ не ламають перевірку', () => {
  const parsed = parseBackup(JSON.stringify({ maxes: {}, logs: [{ id: '1', exId: 'band-press', date: '2026-01-01', reps: 10, band: 'red' }] }))
  assert.ok(parsed.ok && validateData(parsed.data).ok)
})
