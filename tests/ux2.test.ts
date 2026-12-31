/** Регресійні тести етапу UX.2. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { AppData, Load } from '../src/domain/types.ts'
import { CONFIG } from '../src/domain/config.ts'
import { addDays } from '../src/domain/dates.ts'
import { EXERCISES, getExercise } from '../src/domain/catalog.ts'
import { applyCalibration } from '../src/engine/calibration.ts'
import { increaseOne, monotone } from '../src/engine/progression.ts'
import { buildPlan, nextTest } from '../src/engine/planner.ts'
import { exerciseSeries } from '../src/engine/stats.ts'
import { createWorkout, reduce, setKey, type WorkoutEvent } from '../src/workout/machine.ts'
import { cuesFor, type Cue } from '../src/workout/cues.ts'
import { finalizeWorkout, reassess } from '../src/workout/finalize.ts'
import { moveBand, physicalChanged, removeBand, resumeAfterPain, saveBand } from '../src/app/ops.ts'
import { testTitle } from '../src/ui/format.ts'
import { MEDIA, type MediaSpec } from '../src/media/manifest.ts'
import { MODEL_3D, resolveMedia } from '../src/media/adapter.ts'
import { MemoryBackend } from '../src/storage/backend.ts'
import { Repo, MIRROR_KEY, type KeyStore } from '../src/storage/repo.ts'
import { buildBackup, parseBackup } from '../src/storage/backup.ts'
import { validateData } from '../src/storage/validate.ts'
import { SCHEMA_VERSION } from '../src/storage/schema.ts'
import { keepAwake } from '../src/services/wakeLock.ts'
import { band, calibrate, calibrateDay, record, session, withBands, pinProgram } from './fixtures.ts'

pinProgram()

const D = '2026-03-02'
class Keys implements KeyStore {
  m = new Map<string, string>()
  getItem(k: string) { return this.m.get(k) ?? null }
  setItem(k: string, v: string) { this.m.set(k, v) }
  removeItem(k: string) { this.m.delete(k) }
}
const seasoned = (value = 18, load?: Load): AppData => {
  const d = calibrate(withBands(), 'band-row', value, '2026-02-01', { load })
  return { ...d, exercises: { 'band-row': { ...d.exercises['band-row']!, successes: 5, lastPerformed: '2026-02-27', lastCalibrationDate: '2026-02-20' } } }
}
const row = (d: AppData) => d.exercises['band-row']!
const codes = (d: AppData) => d.decisions.filter((x) => x.workoutId === d.history.at(-1)!.id).map((x) => x.code)
const lastCodes = (d: AppData, n: number) => d.decisions.slice(-n).map((x) => x.code)
const L = (bandId: string, setupId = 'feet'): Load => ({ variantId: 'band', bandId, setupId })

test('порядок прогресії точно як у вимозі: 12/11/10 → … → 13/12/12', () => {
  let t = [12, 11, 10]
  const seen = [t.join('/')]
  for (let i = 0; i < 4; i++) { t = increaseOne(t, 3, 1, 15)!; seen.push(t.join('/')) }
  assert.deepEqual(seen, ['12/11/10', '12/11/11', '12/12/11', '12/12/12', '13/12/12'])
  assert.deepEqual(increaseOne([15, 15, 15], 3, 1, 15), null)
  assert.deepEqual(monotone([10, 12, 9, 11]), [10, 10, 9, 9])
})

test('цілі ніколи не зростають від першого підходу до останнього — у будь-якій послідовності тренувань', () => {
  let d = calibrateDay(withBands(), 'upper', '2026-01-01')
  d = calibrateDay(d, 'lower', '2026-01-01')
  let date = '2026-01-02', seed = 7
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n }
  for (let i = 0; i < 160; i++) {
    date = addDays(date, [1, 2, 3, 3, 4, 20, 35][rnd(7)])
    const type = i % 2 ? 'lower' : 'upper'
    const mode = rnd(4) === 0 ? 'short' : 'full'
    const delta = [0, 0, 0, 1, -1, -3, 6][rnd(7)]
    d = session(d, type, date, (t) => Math.max(0, (t ?? 12) + delta), { mode, id: `r${i}` })
    const h = d.history.at(-1)
    if (h?.id === `r${i}` && rnd(3) === 0) d = reassess(d, h.id, Object.fromEntries(h.items.map((x) => [x.exerciseId, [{ difficulty: 'ok' as const }, { technique: 'degraded' as const }, { pain: true }, { difficulty: 'hard' as const }][rnd(4)]])), rnd(5) === 0 ? 'tired' : null)
    for (const s of Object.values(d.exercises)) if (s!.painHold && rnd(2)) d = resumeAfterPain(d, s!.exerciseId)
    for (const s of Object.values(d.exercises)) assert.deepEqual(s!.targets, monotone(s!.targets), `${s!.exerciseId} крок ${i}`)
    for (const item of h?.items ?? []) assert.deepEqual(item.targets, monotone(item.targets))
  }
  assert.ok(validateData(d).ok)
})

test('без відгуку — після двох успіхів; «легко» — одразу; «важко» скидає лічильник; поріг у конфігурації', () => {
  assert.equal(CONFIG.progression.successesWithoutFeedback, 2)
  let d = session(seasoned(), 'upper', D)
  const hard = reassess(d, d.history.at(-1)!.id, { 'band-row': { difficulty: 'hard' } }, null)
  assert.equal(row(hard).successStreak, 0)
  d = session(hard, 'upper', addDays(D, 3))
  assert.deepEqual([row(d).targets, codes(d)], [[12, 11, 10], ['SUCCESS_WAIT']])
  d = reassess(d, d.history.at(-1)!.id, { 'band-row': { difficulty: 'easy' } }, null)
  assert.deepEqual(row(d).targets, [12, 11, 11])
})

test('перевищення плану не піднімає цілі стрибком без підтвердження', () => {
  const d = session(seasoned(), 'upper', D, () => 15)
  assert.deepEqual([row(d).targets, codes(d)], [[12, 11, 10], ['TOP_REACHED_ONCE']])
})

const pending = () => session(session(seasoned(), 'upper', D, () => 15), 'upper', addDays(D, 3), () => 15)
const onlyTest = (value: number) => (t: number | null, w: { itemIndex: number; plan: { items: { kind: string }[] } }) => (w.plan.items[w.itemIndex].kind === 'test' ? value : t!)

test('важче навантаження не приймається за поганої техніки, втоми чи болю', () => {
  const base = pending()
  const ok = session(base, 'upper', addDays(D, 7), onlyTest(18))
  assert.equal(row(ok).load.bandId, 'b2')
  const id = ok.history.at(-1)!.id
  for (const [feedback, wellbeing] of [[{ 'band-row': { technique: 'degraded' as const } }, null], [{}, 'tired' as const]] as const) {
    const d = reassess(ok, id, feedback, wellbeing)
    assert.equal(row(d).load.bandId, 'b1')
    assert.deepEqual(row(d).targets, row(base).targets)
    assert.deepEqual(codes(d), ['HEAVIER_REJECTED_CONDITIONS'])
  }
  const hurt = reassess(ok, id, { 'band-row': { pain: true } }, null)
  assert.deepEqual([row(hurt).load.bandId, row(hurt).painHold, row(hurt).pendingTest], ['b1', true, null])
})

test('«не відпочивший» у калібруванні: важче відхиляється, повторний тест нічого не підвищує', () => {
  const d = seasoned()
  const heavy = applyCalibration(d, { ...record(d, 'band-row', 25, D, { load: L('b2'), testType: 'heavier' }), conditions: { fullRom: true, controlledTempo: true, rested: false } })
  assert.equal(row(heavy).load.bandId, 'b1')
  const month = applyCalibration(d, { ...record(d, 'band-row', 40, D, { load: L('b1'), testType: 'monthly' }), conditions: { fullRom: true, controlledTempo: true, rested: false } })
  assert.deepEqual(row(month).targets, row(d).targets)
  assert.equal(row(month).pendingTest, null)
  assert.equal(row(month).testPostponedUntil, addDays(D, 3))
  assert.equal(row(month).lastCalibrationDate, row(d).lastCalibrationDate)
  const lowTired = applyCalibration(d, { ...record(d, 'band-row', 10, D, { load: L('b1'), testType: 'monthly' }), conditions: { fullRom: true, controlledTempo: true, rested: false } })
  assert.deepEqual(row(lowTired).targets, row(d).targets, 'втома не привід і знижувати')
  const form = applyCalibration(d, record(d, 'band-row', 12, D, { load: L('b1'), testType: 'monthly', technique: 'degraded' }))
  // UX.3: непридатний тест не змінює постійні цілі; порушена техніка — тимчасове полегшення
  assert.deepEqual([row(form).targets, row(form).rampFactor], [row(d).targets, CONFIG.breaks.easeFactor])
  const first = applyCalibration(withBands(), { ...record(withBands(), 'band-row', 40, D), conditions: { fullRom: false, controlledTempo: true, rested: true } })
  assert.equal(row(first).pendingTest, null)
})

test('надто складне початкове калібрування планує тест легшої резинки без зациклення', () => {
  let d = calibrate(withBands(), 'band-row', 7, '2026-03-01', { load: L('b2') })
  assert.deepEqual(row(d).pendingTest, { load: L('b1'), reason: 'lighter' })
  assert.ok(lastCodes(d, 2).includes('LIGHTER_SUGGESTED'))
  const item = buildPlan(d, 'upper', 'full', '2026-03-03').items[0]
  assert.deepEqual([item.kind, item.testType, item.load.bandId], ['test', 'lighter', 'b1'])
  d = session(d, 'upper', '2026-03-03', onlyTest(40))
  assert.equal(row(d).load.bandId, 'b1')
  assert.equal(row(d).pendingTest, null, 'не повертаємось одразу на щойно залишену важчу')
  const easiest = calibrate(withBands(), 'band-row', 7, '2026-03-01')
  assert.equal(row(easiest).pendingTest, null)
})

test('після невдалого тесту важчого повтор — не раніше паузи', () => {
  let d = session(pending(), 'upper', addDays(D, 7), onlyTest(8))
  assert.equal(row(d).heavierBlockedUntil, addDays(D, 7 + CONFIG.progression.heavierRetryDays))
  d = session(session(d, 'upper', addDays(D, 10), () => 15), 'upper', addDays(D, 14), () => 15)
  assert.deepEqual([row(d).pendingTest, codes(d)], [null, ['HEAVIER_WAIT']])
  d = { ...d, exercises: { 'band-row': { ...row(d), lastCalibrationDate: addDays(D, 20) } } }
  d = session(d, 'upper', addDays(D, 22), () => 15)
  assert.deepEqual([row(d).pendingTest?.reason, codes(d)], ['heavier', ['HEAVIER_SUGGESTED']])
})

test('пропущений тест переноситься на кілька днів', () => {
  const before = pending()
  const plan = buildPlan(before, 'upper', 'full', addDays(D, 7))
  assert.equal(plan.items[0].kind, 'test')
  let w = createWorkout('skip', plan, 10, Date.parse(addDays(D, 7) + 'T12:00:00'))
  w = reduce(w, { type: 'WARMUP_DONE' }, w.startedAt + 1)
  w = reduce(w, { type: 'SKIP_EXERCISE', exerciseId: 'band-row', pain: false }, w.startedAt + 2)
  assert.equal(w.phase, 'completed')
  const after = finalizeWorkout({ ...before, active: w })
  assert.equal(row(after).testPostponedUntil, addDays(D, 7 + CONFIG.monthly.postponeDays))
  assert.deepEqual([after.history.length, after.decisions.at(-1)!.code], [before.history.length, 'TEST_SKIPPED'])
  assert.equal(buildPlan(after, 'upper', 'full', addDays(D, 9)).items[0].kind, 'work')
})

test('скорочене й часткове тренування не змінюють постійну програму', () => {
  const d0 = seasoned()
  const short = session(d0, 'upper', D, (t) => t!, { mode: 'short' })
  assert.deepEqual([row(short).targets, row(short).successStreak, row(short).successes, codes(short)], [[12, 11, 10], 0, 5, ['SHORT_HOLD']])
  const one = session(d0, 'upper', D, (t) => t! - 3, { mode: 'short' })
  assert.deepEqual(row(one).targets, [12, 11, 10])
  const twice = session(one, 'upper', addDays(D, 3), (t) => t! - 3, { mode: 'short' })
  // UX.3: скорочений план не знижує постійні цілі — лише тимчасово полегшує наступне тренування
  assert.deepEqual([row(twice).targets, row(twice).rampFactor, codes(twice)], [[12, 11, 10], CONFIG.breaks.easeFactor, ['SHORT_EASE']])
})

test('перерва >28 днів: два кроки повернення, потім рекомендація повторного калібрування', () => {
  let d = seasoned()
  const first = buildPlan(d, 'upper', 'full', '2026-04-10')
  assert.deepEqual([first.items[0].kind, first.items[0].adjust, first.items[0].reasons.map((r) => r.code)], ['work', 0.7, ['RETURN_RECALIBRATE']])
  d = session(d, 'upper', '2026-04-10')
  assert.deepEqual([row(d).targets, row(d).rampFactor, row(d).recalibrationAdvised], [[12, 11, 10], 0.85, true])
  const second = buildPlan(d, 'upper', 'full', '2026-04-13').items[0]
  assert.deepEqual([second.kind, second.adjust], ['work', 0.85])
  d = session(d, 'upper', '2026-04-13')
  assert.ok(codes(d).includes('RECALIBRATION_ADVISED'))
  const third = buildPlan(d, 'upper', 'full', '2026-04-16').items[0]
  assert.deepEqual([third.kind, third.testType], ['test', 'return'])
  d = session(d, 'upper', '2026-04-16', onlyTest(18))
  assert.equal(row(d).recalibrationAdvised, false)
})

test('провалене повернення — це вже постійна зміна', () => {
  const d = session(seasoned(), 'upper', '2026-03-18', (t) => t! - 4)
  assert.deepEqual(codes(d), ['RETURN_FAILED_REDUCE'])
  assert.deepEqual(row(d).targets, [6, 5, 5])
})

test('біль: без автоматичного повернення й максимальних тестів; повернення лише вручну й спершу легше', () => {
  let d = session(seasoned(), 'upper', D)
  d = reassess(d, d.history.at(-1)!.id, { 'band-row': { pain: true } }, null)
  for (const day of [3, 40, 90]) assert.equal(buildPlan(d, 'upper', 'full', addDays(D, day)).items.length, 0)
  assert.equal(nextTest(d, addDays(D, 40)), null)
  d = resumeAfterPain(d, 'band-row', new Date('2026-03-06T10:00:00'))
  assert.deepEqual([row(d).painHold, row(d).targets, row(d).rampFactor], [false, [12, 11, 10], 0.8])
  const item = buildPlan(d, 'upper', 'full', '2026-03-06').items[0]
  assert.deepEqual([item.kind, item.targets, item.reasons.map((r) => r.code)], ['work', [9, 8], ['PAIN_CHECK']])
  d = session(d, 'upper', '2026-03-06')
  assert.deepEqual([row(d).targets, row(d).rampFactor, codes(d)], [[12, 11, 10], null, ['RETURN_OK']])
  assert.equal(resumeAfterPain(d, 'band-row'), d)
})

test('рекорди: робочі та контрольні окремо, непридатні тести не в залік, навантаження не змішуються', () => {
  let d = session(seasoned(), 'upper', D, () => 15)
  d = applyCalibration(d, record(d, 'band-row', 50, addDays(D, 1), { load: L('b1'), testType: 'monthly', technique: 'degraded' }))
  d = calibrate(d, 'band-row', 11, addDays(D, 2), { load: L('b2') })
  const series = exerciseSeries(d, 'band-row')
  const b1 = series.find((s) => s.load.bandId === 'b1')!
  assert.deepEqual([b1.testBest!.value, b1.workBest!.value], [18, 15])
  assert.equal(b1.tests.some((p) => p.value === 50 && !p.valid), true)
  assert.equal(series.length, 2)
})

test('назви тестів різні', () => {
  const l = L('b2')
  const names = (['monthly', 'heavier', 'lighter', 'return'] as const).map((k) => testTitle(k, l, L('b1')))
  assert.deepEqual(names, ['Місячний контрольний тест', 'Тест важчої резинки', 'Тест легшої резинки', 'Контроль після перерви'])
  assert.equal(testTitle('heavier', { variantId: 'decline', bandId: null, setupId: 'none' }), 'Тест важчого варіанта')
})

test('нова вправа з тією самою резинкою все одно чекає «Готовий»', () => {
  const d = calibrate(calibrate(withBands(), 'band-press', 14, D, { load: L('b1', 'under-feet') }), 'band-curl', 16, D, { load: L('b1', 'under-feet') })
  let w = createWorkout('p', buildPlan(d, 'upper', 'full', addDays(D, 1)), 10, 0)
  const send = (e: WorkoutEvent, at: number) => { w = reduce(w, e, at) }
  send({ type: 'WARMUP_DONE' }, 1); send({ type: 'READY' }, 2)
  send({ type: 'COMPLETE_SET', key: setKey(w), value: 9 }, 3); send({ type: 'SKIP_REST', key: setKey(w) }, 4)
  send({ type: 'COMPLETE_SET', key: setKey(w), value: 9 }, 5)
  assert.equal(w.phase, 'transition')
  send({ type: 'SKIP_REST', key: setKey(w) }, 6)
  assert.deepEqual([w.phase, w.deadline], ['preparation', null])
})

test('планка: сигнали старту й кінця (також достроково); фоновий підхід без передзаповнення', () => {
  const d = calibrate(withBands(), 'plank', 50, D)
  let w = createWorkout('s', buildPlan(d, 'lower', 'full', addDays(D, 1)), 5, 0)
  let now = 0
  const heard: Cue[] = []
  const send = (e: WorkoutEvent, ms = 0) => { const p = w, pn = now; now += ms; w = reduce(w, e, now); heard.push(...cuesFor(p, w, pn, now)) }
  send({ type: 'WARMUP_DONE' }, 100); send({ type: 'READY' }, 100)
  for (let i = 0; i < 5; i++) send({ type: 'TICK', visible: true }, 1000)
  assert.deepEqual(heard.filter((c) => c !== 'tick'), ['warmupDone', 'holdStart'])
  heard.length = 0
  send({ type: 'TICK', visible: true }, 1000); send({ type: 'STOP_TIMED', key: setKey(w) }, 200)
  assert.deepEqual(heard, ['timedDone'])
  send({ type: 'REDO_SET' }, 100); send({ type: 'READY' }, 100); send({ type: 'READY' }, 100)
  send({ type: 'TICK', visible: true }, 600000)
  assert.deepEqual([w.phase, w.confirmValue, w.unverified], ['setConfirmation', null, true])
})

test('резинки: заміна гуми вимагає калібрування, уточнення невідомого — ні', () => {
  let d = seasoned()
  const b = d.bands[0]
  assert.equal(physicalChanged(b, { ...b, widthMm: 20, name: 'інша назва', color: '#000000' }), false)
  const known = { ...b, widthMm: 20, resistance: { min: 5, max: 10, unit: 'kg' as const, conditions: '' } }
  assert.equal(physicalChanged(known, { ...known, widthMm: 30 }), true)
  assert.equal(physicalChanged(known, { ...known, resistance: { ...known.resistance, unit: 'lb' } }), true)
  d = saveBand(d, { ...known, widthMm: 30 }, true, new Date('2026-03-03T10:00:00'))
  assert.equal(row(d).needsRecalibration, true)
  assert.deepEqual(buildPlan(d, 'upper', 'full', '2026-03-04').excluded.find((x) => x.exerciseId === 'band-row')?.code, 'NEEDS_RECALIBRATION')
  d = calibrate(d, 'band-row', 18, '2026-03-04')
  assert.equal(row(d).needsRecalibration, false)
})

test('резинки: пошкоджена не пропонується; видалення й зміна порядку прибирають застарілі тести', () => {
  const d = pending()
  assert.equal(row(d).pendingTest!.load.bandId, 'b2')
  assert.equal(row(removeBand(d, 'b2')).pendingTest, null)
  assert.equal(row(moveBand(d, 'b2', -1)).pendingTest, null)
  assert.equal(row(moveBand(d, 'b3', -1)).pendingTest!.load.bandId, 'b2')
  const hurt = saveBand(d, { ...d.bands[0], condition: 'damaged' })
  assert.equal(buildPlan(hurt, 'upper', 'full', addDays(D, 7)).excluded.find((x) => x.exerciseId === 'band-row')?.code, 'BAND_UNAVAILABLE')
  assert.equal(removeBand(d, 'b1').bands.find((b) => b.id === 'b1')!.status, 'archived')
  assert.equal(saveBand(d, band('b9')).bands.length, 4)
})

test('media: перелік F.2.9 відповідає каталогу; затверджено все, крім двостороннього жиму без файлів', () => {
  assert.equal(MEDIA.length, 11) // 10 вправ; жим має дві специфікації (двосторонній без файлів і одноручний)
  assert.deepEqual(new Set(MEDIA.map((m) => m.exerciseId)), new Set(EXERCISES.map((e) => e.id)))
  for (const m of MEDIA) {
    const ex = getExercise(m.exerciseId)
    assert.ok(ex.variants.some((v) => v.id === m.variantId), m.sourceId)
    for (const s of m.setupIds) assert.ok(s === 'none' || ex.setups.some((x) => x.id === s), `${m.sourceId} ${s}`)
    assert.equal(m.approved, m.sourceId !== 'press', m.sourceId)
  }
  for (const key of Object.keys(MODEL_3D)) {
    const [id, v, s] = key.split('|')
    const ex = EXERCISES.find((e) => e.id === id)!
    assert.ok(ex.variants.some((x) => x.id === v) && (s === 'none' || ex.setups.some((x) => x.id === s)), key)
  }
})

test('media: враховує варіант і спосіб; чужу анімацію не показує', () => {
  const press = (setupId: string): Load => ({ variantId: 'band', bandId: 'b1', setupId })
  const approved: MediaSpec[] = MEDIA.map((m) => ({ ...m, approved: true, video: `media/${m.sourceId}.mp4`, poster: `media/${m.sourceId}.webp`, altPoster: `media/${m.sourceId}-2.webp` }))
  assert.deepEqual(resolveMedia('band-press', press('under-one-foot'), '/sport/', approved), { kind: 'video', src: '/sport/media/press.mp4', poster: '/sport/media/press.webp', altPoster: '/sport/media/press-2.webp' })
  assert.deepEqual(resolveMedia('band-press', press('under-feet'), '/', approved), { kind: 'model3d', id: 'band-press' })
  assert.deepEqual(resolveMedia('band-press', press('under-one-foot'), '/'), { kind: 'placeholder' }, 'незатверджене не підключається')
  assert.equal(resolveMedia('plank', { variantId: 'standard', bandId: null, setupId: 'none' }, '/', approved).kind, 'image')
  assert.equal(resolveMedia('plank', { variantId: 'knees', bandId: null, setupId: 'none' }, '/', approved).kind, 'placeholder')
  assert.equal(resolveMedia('band-row', press('feet'), '/', approved).kind, 'model3d', 'непідтверджена відповідність')
  assert.equal(resolveMedia('band-squat', { variantId: 'bodyweight', bandId: null, setupId: 'none' }, '/').kind, 'video')
})

const v2 = () => JSON.parse(readFileSync(new URL('./data-v2.json', import.meta.url), 'utf8'))

test('перехід версій: дані v2 (з активним тренуванням) оновлюються без втрат', async () => {
  const raw = v2(), b = new MemoryBackend(); b.value = raw
  const repo = new Repo(b, new Keys())
  const r = await repo.load()
  assert.equal(r.status, 'ok')
  assert.equal(repo.data.schemaVersion, SCHEMA_VERSION)
  assert.equal(repo.data.history.length, raw.history.length)
  assert.equal(repo.data.calibrations.length, raw.calibrations.length)
  assert.equal(repo.data.active!.results.length, 1)
  assert.equal(repo.data.exercises['band-squat']!.painHold, true)
  for (const s of Object.values(repo.data.exercises)) assert.deepEqual(s!.targets, monotone(s!.targets))
  assert.ok(b.stashed.has('before-upgrade-v2'))
  const again = new Repo(b, new Keys()); assert.equal((await again.load()).status, 'ok')
  const text = JSON.stringify({ format: 'sport-backup', version: 2, exportedAt: 'x', data: v2(), photos: [] })
  const parsed = parseBackup(text)
  assert.ok(parsed.ok, parsed.ok ? '' : parsed.error)
})

test('дані новішої версії не чіпаються', async () => {
  const newer = SCHEMA_VERSION + 1
  const b = new MemoryBackend(); b.value = { schemaVersion: newer, revision: 1 }
  assert.equal((await new Repo(b, new Keys()).load()).status, 'newer')
  assert.deepEqual(b.value, { schemaVersion: newer, revision: 1 })
  assert.equal(b.stashed.size, 0)
})

test('помилка запису: зміни лишаються в черзі й записуються пізніше', async () => {
  const b = new MemoryBackend(), repo = new Repo(b, new Keys()); await repo.load()
  const write = b.write.bind(b)
  b.write = async () => { throw new Error('disk') }
  const errors: string[] = []; repo.onError = (e) => errors.push(e)
  repo.update((d) => ({ ...d, lastBackupAt: 'a' })); await new Promise((r) => setTimeout(r, 5))
  assert.deepEqual([errors, repo.unsaved], [['other'], true])
  b.write = write; await repo.flush()
  assert.equal((b.value as AppData).lastBackupAt, 'a')
  assert.equal(repo.unsaved, false)
})

test('раптове закриття посеред тренування й повторний імпорт', async () => {
  const b = new MemoryBackend(), keys = new Keys(), repo = new Repo(b, keys); await repo.load()
  repo.update(() => ({ ...seasoned(), revision: 0 })); await repo.flush()
  b.write = async () => new Promise<boolean>(() => {}) // запис у БД так і не завершиться
  repo.update((d) => ({ ...d, active: createWorkout('x', buildPlan(d, 'upper', 'full', D), 10, 5) }))
  assert.ok(keys.getItem(MIRROR_KEY))
  const restored = new MemoryBackend(); restored.value = structuredClone(b.value)
  const next = new Repo(restored, keys); await next.load()
  assert.equal(next.data.active?.id, 'x')

  const own = new MemoryBackend(), r2 = new Repo(own, new Keys()); await r2.load()
  r2.update(() => ({ ...seasoned(), revision: 0 })); await r2.flush()
  const incoming = calibrateDay(withBands(), 'lower', D)
  await r2.replace(incoming); await r2.replace(incoming)
  assert.equal((own.stashed.get('before-replace') as AppData).calibrations.length, 1, 'запасна копія — власні дані, а не повтор імпорту')
  const noPhotos = parseBackup(JSON.stringify(await buildBackup({ ...incoming, photos: [{ id: 'ph', date: D, view: 'front' }] }, own, false)))
  assert.ok(noPhotos.ok && noPhotos.summary.photos === 0 && noPhotos.data.photos.length === 1)
})

test('wake lock: без API нічого; після повернення з фону запитується знову; звільняється', async () => {
  const doc = { hidden: false, l: [] as (() => void)[], addEventListener(_: string, f: () => void) { this.l.push(f) }, removeEventListener(_: string, f: () => void) { this.l = this.l.filter((x) => x !== f) } }
  keepAwake({}, doc as never)()
  let requested = 0, released = 0
  const stop = keepAwake({ wakeLock: { request: async () => { requested++; return { release: async () => { released++ } } } } }, doc as never)
  doc.hidden = true; doc.l.forEach((f) => f())
  doc.hidden = false; doc.l.forEach((f) => f())
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(requested, 2)
  stop(); await new Promise((r) => setTimeout(r, 0))
  assert.deepEqual([released >= 1, doc.l.length], [true, 0])
})

test('біль під час тесту легшої резинки теж реєструється', () => {
  let d = calibrate(withBands(), 'band-row', 7, '2026-03-01', { load: L('b2') })
  d = session(d, 'upper', '2026-03-03', onlyTest(12))
  d = reassess(d, d.history.at(-1)!.id, { 'band-row': { pain: true } }, null)
  assert.deepEqual([row(d).painHold, row(d).load.bandId, row(d).pendingTest], [true, 'b2', null])
})
