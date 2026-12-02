/** Регресійні тести етапу UX.3. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { AppData, ExerciseState, HistoryEntry, Load, TestType } from '../src/domain/types.ts'
import { CONFIG } from '../src/domain/config.ts'
import { addDays } from '../src/domain/dates.ts'
import { getExercise } from '../src/domain/catalog.ts'
import { HIDDEN_OPTIONS, allowedVariants, isLoadAllowed, type HiddenOption } from '../src/domain/availability.ts'
import { stepLoad, suggestLoad } from '../src/domain/load.ts'
import { applyCalibration } from '../src/engine/calibration.ts'
import { execution } from '../src/engine/progression.ts'
import { buildPlan, nextTest } from '../src/engine/planner.ts'
import { exerciseSeries } from '../src/engine/stats.ts'
import { createWorkout, reduce, setKey, type WorkoutEvent } from '../src/workout/machine.ts'
import { finalizeWorkout, reassess } from '../src/workout/finalize.ts'
import { resumeAfterPain } from '../src/app/ops.ts'
import { demoLoad, resolveMedia } from '../src/media/adapter.ts'
import { MemoryBackend } from '../src/storage/backend.ts'
import { Repo, type KeyStore } from '../src/storage/repo.ts'
import { buildBackup, parseBackup, restorePhotos } from '../src/storage/backup.ts'
import { validateData } from '../src/storage/validate.ts'
import { calibrate, calibrateDay, png, record, session, withBands } from './fixtures.ts'

const D = '2026-03-02'
const E = CONFIG.breaks.easeFactor
class Keys implements KeyStore {
  m = new Map<string, string>()
  getItem(k: string) { return this.m.get(k) ?? null }
  setItem(k: string, v: string) { this.m.set(k, v) }
  removeItem(k: string) { this.m.delete(k) }
}
const L = (bandId: string, setupId = 'feet'): Load => ({ variantId: 'band', bandId, setupId })
const row = (d: AppData) => d.exercises['band-row']!
const codes = (d: AppData) => d.decisions.filter((x) => x.workoutId === d.history.at(-1)!.id).map((x) => x.code)
const patch = (d: AppData, p: Partial<ExerciseState>): AppData => ({ ...d, exercises: { ...d.exercises, 'band-row': { ...row(d), ...p } } })
const seasoned = (value = 18, opts: Parameters<typeof calibrate>[4] = {}) =>
  patch(calibrate(withBands(), 'band-row', value, '2026-02-01', opts), { successes: 5, lastPerformed: '2026-02-27', lastCalibrationDate: '2026-02-20' })
/** Цілі 15/15/14, попередній придатний максимум 18. */
const grown = () => patch(seasoned(18), { targets: [15, 15, 14] })
const control = (d: AppData, value: number, o: { date?: string; testType?: TestType; rested?: boolean; technique?: 'good' | 'degraded'; load?: Load } = {}) => {
  const r = record(d, 'band-row', value, o.date ?? D, { testType: o.testType ?? 'monthly', load: o.load ?? row(d).load, technique: o.technique })
  return applyCalibration(d, { ...r, conditions: { ...r.conditions, rested: o.rested ?? true } })
}
const last = (d: AppData) => d.decisions.at(-1)!.code

// ── §2 контрольний тест ──
test('приклад вимоги: цілі 15/15/14, максимум 18 → 19: цілі не знижуються', () => {
  const d = control(grown(), 19)
  assert.deepEqual([row(d).targets, row(d).rampFactor, row(d).pendingTest, last(d)], [[15, 15, 14], null, null, 'CONTROL_CONFIRMED'])
  assert.equal(row(d).lastCalibrationDate, D)
  assert.equal(exerciseSeries(d, 'band-row')[0].testBest!.value, 19)
})

test('місячний тест після прогресії тренуваннями (повний шлях через тренування)', () => {
  let d = seasoned(18)
  for (let i = 0; i < 8; i++) d = session(d, 'upper', addDays('2026-02-22', i * 3 - 30 + 30), (t) => t!, { id: `p${i}` })
  const before = row(d).targets
  assert.ok(before[0] + before[1] + before[2] > 33, 'тренування справді підняли цілі')
  d = patch(d, { lastCalibrationDate: '2026-02-01', lastPerformed: '2026-03-18' })
  d = session(d, 'upper', '2026-03-22', (t, w) => (w.plan.items[w.itemIndex].kind === 'test' ? 18 : t!), { id: 'm' })
  assert.deepEqual([row(d).targets, codes(d)], [before, ['CONTROL_CONFIRMED']])
})

test('великий результат не підвищує навантаження й не планує важчу резинку з одного тесту', () => {
  const d = control(grown(), 40)
  assert.deepEqual([row(d).targets, row(d).pendingTest, row(d).load.bandId], [[15, 15, 14], null, 'b1'])
})

test('незначне погіршення за успішних тренувань — навантаження збережено', () => {
  const d = control(patch(seasoned(18), { targets: [12, 11, 10] }), 17)
  assert.deepEqual([row(d).targets, row(d).rampFactor, last(d)], [[12, 11, 10], null, 'CONTROL_DIP_HOLD'])
})

test('незначне погіршення з невдалими тренуваннями — тимчасове полегшення', () => {
  let d = session(seasoned(18), 'upper', '2026-02-28', (t) => t! - 1)
  d = control(d, 17)
  assert.deepEqual([row(d).targets, row(d).rampFactor, last(d)], [[12, 11, 10], E, 'CONTROL_DECLINE_EASE'])
})

test('значне погіршення — тимчасове полегшення, постійні цілі лишаються; успіх повертає', () => {
  let d = control(seasoned(18), 14)
  assert.deepEqual([row(d).targets, row(d).rampFactor, last(d)], [[12, 11, 10], E, 'CONTROL_DECLINE_EASE'])
  const item = buildPlan(d, 'upper', 'full', '2026-03-05').items[0]
  assert.deepEqual([item.kind, item.targets], ['work', [10, 9]])
  d = session(d, 'upper', '2026-03-05')
  assert.deepEqual([row(d).targets, row(d).rampFactor], [[12, 11, 10], null])
})

test('повторне невелике погіршення — тимчасове полегшення', () => {
  let d = control(seasoned(20), 19)
  assert.equal(last(d), 'CONTROL_DIP_HOLD')
  d = control(d, 18, { date: '2026-04-02' })
  assert.deepEqual([last(d), row(d).rampFactor], ['CONTROL_DECLINE_EASE', E])
})

test('максимум нижчий за робочу ціль — тимчасове полегшення', () => {
  const d = control(grown(), 14)
  assert.deepEqual([row(d).targets, last(d)], [[15, 15, 14], 'CONTROL_BELOW_PLAN'])
})

test('без зіставного попереднього тесту порівняння не вигадується', () => {
  // субмаксимальний старт, інший спосіб і непридатний тест — не зіставні
  let d = seasoned(15, { testType: 'submax' })
  d = control(d, 13, { date: '2026-02-25', rested: false })
  d = control(d, 16)
  assert.deepEqual([last(d), row(d).targets], ['CONTROL_BASELINE', [12, 11, 10]])
  assert.match(d.decisions.at(-1)!.detail, /^максимум 16$/)
  d = control(d, 16, { date: '2026-04-02' })
  assert.equal(last(d), 'CONTROL_CONFIRMED')
})

test('непридатний контрольний тест не підтверджує прогрес і не знижує цілі', () => {
  for (const o of [{ rested: false }, { technique: 'degraded' as const }]) {
    const d = control(grown(), 30, o)
    assert.deepEqual([row(d).targets, row(d).lastCalibrationDate, row(d).testPostponedUntil], [[15, 15, 14], '2026-02-20', addDays(D, 3)])
    assert.equal(exerciseSeries(d, 'band-row')[0].testBest!.value, 18)
  }
})

test('тест після довгої перерви: не гірше — без змін; нижче — перерахунок лише вниз', () => {
  assert.deepEqual(row(control(grown(), 18, { testType: 'return' })).targets, [15, 15, 14])
  assert.deepEqual(row(control(grown(), 40, { testType: 'return' })).targets, [15, 15, 14])
  const d = control(grown(), 16, { testType: 'return' })
  assert.deepEqual([row(d).targets, last(d)], [[11, 10, 9], 'RETURN_TEST_LOWERED'])
})

test('інша резинка та свідоме перекалібрування обробляються окремо від контролю', () => {
  const other = control(grown(), 16, { testType: 'max', load: L('b2') })
  assert.deepEqual([row(other).load.bandId, row(other).targets], ['b2', [11, 10, 9]])
  const redo = control(grown(), 19, { testType: 'max' })
  assert.deepEqual([row(redo).targets, last(redo)], [[13, 12, 11], 'CALIBRATED'])
  assert.deepEqual(row(control(seasoned(18), 40, { testType: 'max' })).targets, [15, 14, 13])
})

// ── §3 повнота виконання ──
function early(d: AppData, values: number[], o: { mode?: 'full' | 'short'; finish?: boolean; skip?: boolean; id?: string; date?: string } = {}) {
  const date = o.date ?? D
  let w = createWorkout(o.id ?? 'e', buildPlan(d, 'upper', o.mode ?? 'full', date), 10, Date.parse(`${date}T12:00:00`))
  let now = w.startedAt
  const send = (e: WorkoutEvent) => { w = reduce(w, e, ++now) }
  send({ type: 'WARMUP_DONE' })
  for (const v of values) {
    if (w.phase === 'rest' || w.phase === 'transition') send({ type: 'SKIP_REST', key: setKey(w) })
    if (w.phase === 'preparation') send({ type: 'READY' })
    send({ type: 'COMPLETE_SET', key: setKey(w), value: v })
  }
  if (o.skip) send({ type: 'SKIP_EXERCISE', exerciseId: w.plan.items[w.itemIndex].exerciseId, pain: false })
  if (o.finish) send({ type: 'FINISH' })
  while (w.phase !== 'completed') send({ type: 'SKIP_EXERCISE', exerciseId: w.plan.items[w.itemIndex].exerciseId, pain: false })
  return finalizeWorkout({ ...d, active: w })
}

test('часткова вправа з невдалим підходом не рахується як невдача', () => {
  const d0 = patch(seasoned(), { failStreak: 1, successStreak: 1 })
  const d = early(d0, [5], { finish: true })
  assert.deepEqual([codes(d), row(d).failStreak, row(d).targets, row(d).successStreak], [['PARTIAL_HOLD'], 1, [12, 11, 10], 0])
  const clean = early(d0, [12], { finish: true })
  assert.equal(row(clean).successStreak, 1, 'успішна часткова вправа нічого не додає й не скидає')
})

test('достроково завершене тренування: повна вправа не стає доказом для підвищення', () => {
  let d0 = calibrate(seasoned(), 'band-curl', 18, '2026-02-01')
  d0 = patch(d0, { successStreak: 1 })
  const d = early(d0, [12, 11, 10], { finish: true })
  assert.equal(d.history.at(-1)!.endedEarly, true)
  assert.deepEqual([row(d).targets, row(d).successStreak], [[12, 11, 10], 1])
  assert.ok(codes(d).includes('PARTIAL_WORKOUT_HOLD'))
  const rated = reassess(d, 'e', { 'band-row': { difficulty: 'easy' } }, null)
  assert.deepEqual(row(rated).targets, [12, 11, 10], 'оцінка «легко» цього не обходить')
  const failed = early(patch(d0, { failStreak: 1 }), [10, 9, 8], { finish: true })
  assert.deepEqual(row(failed).targets, [10, 9, 8], 'повна вправа з повторною невдачею — доказ для зниження')
})

test('пропуск іншої вправи не знецінює повністю виконану', () => {
  let d0 = calibrate(seasoned(), 'band-curl', 18, '2026-02-01')
  d0 = patch(d0, { successStreak: 1 })
  const d = early(d0, [12, 11, 10])
  assert.deepEqual([d.history.at(-1)!.status, d.history.at(-1)!.endedEarly], ['partial', false])
  assert.deepEqual(row(d).targets, [12, 11, 11])
  assert.ok(codes(d).includes('SKIPPED_HOLD'))
})

test('класифікація виконання', () => {
  const item = buildPlan(seasoned(), 'upper', 'full', D).items[0]
  const set = { setIndex: 0 } as never
  assert.deepEqual([execution(item, []), execution(item, [set]), execution(item, [set, set, set])], ['skipped', 'partial', 'complete'])
})

test('скорочене тренування ніколи не змінює постійні цілі, навіть із повторною технікою чи невдачею', () => {
  let d = seasoned()
  for (let i = 0; i < 2; i++) d = session(d, 'upper', addDays(D, i * 3), (t) => t!, { mode: 'short', id: `t${i}` })
  assert.deepEqual(row(d).targets, [12, 11, 10])
  d = seasoned()
  for (let i = 0; i < 4; i++) {
    d = session(d, 'upper', addDays(D, i * 3), () => 3, { mode: 'short', id: `s${i}` })
    assert.deepEqual(row(d).targets, [12, 11, 10])
  }
  let t = session(seasoned(), 'upper', D, (x) => x!, { mode: 'short', id: 'a' })
  for (const [i, id] of ['a2', 'a3'].entries()) {
    t = session(t, 'upper', addDays(D, 3 + i * 3), (x) => x!, { mode: 'short', id })
    t = reassess(t, id, { 'band-row': { technique: 'degraded' } }, null)
  }
  assert.deepEqual([row(t).targets, row(t).rampFactor], [[12, 11, 10], E])
})

// ── §4 біль і непридатне калібрування ──
const painful = () => {
  const d = session(seasoned(), 'upper', D, (t) => t!, { id: 'pain' })
  return reassess(d, 'pain', { 'band-row': { pain: true } }, null)
}

test('перекалібрування не обходить паузу через біль', () => {
  const d = painful()
  for (const load of [L('b1'), L('b2')]) {
    const after = control(d, 30, { testType: 'max', load, date: '2026-03-04' })
    assert.deepEqual([row(after).painHold, row(after).load.bandId, row(after).targets, last(after)], [true, 'b1', [12, 11, 10], 'PAIN_CALIBRATION_BLOCKED'])
  }
  assert.equal(buildPlan(control(d, 30, { date: '2026-03-04' }), 'upper', 'full', '2026-03-06').items.length, 0)
})

test('після «біль минув» спершу полегшене тренування: без тестів і без обходу', () => {
  let d = resumeAfterPain(painful(), 'band-row', new Date('2026-04-20T10:00:00'))
  d = patch(d, { lastCalibrationDate: '2026-01-01' })
  assert.equal(row(d).painReturn, true)
  assert.match(d.decisions.at(-1)!.text, /не медичне підтвердження/)
  assert.equal(nextTest(d, '2026-04-20'), null)
  const item = buildPlan(d, 'upper', 'full', '2026-04-20').items[0]
  assert.deepEqual([item.kind, item.adjust < 1, item.reasons.some((r) => r.code === 'PAIN_CHECK')], ['work', true, true])
  const bypass = control(d, 30, { testType: 'max', date: '2026-04-20' })
  assert.deepEqual([row(bypass).painReturn, row(bypass).targets], [true, [12, 11, 10]])
  const failed = session(d, 'upper', '2026-04-20', (t) => t! - 2, { id: 'f' })
  assert.deepEqual([row(failed).painReturn, row(failed).rampFactor != null], [true, true])
  assert.equal(buildPlan(failed, 'upper', 'full', '2026-04-23').items[0].kind, 'work')
  const skipped = early(d, [], { date: '2026-04-20', id: 'sk' })
  assert.equal(row(skipped).painReturn, true)
  const ok = session(d, 'upper', '2026-04-20', (t) => t!, { id: 'ok' })
  assert.equal(row(ok).painReturn, false)
})

test('після болю й заміни гуми калібрування можливе, але повернення триває', () => {
  let d = resumeAfterPain(painful(), 'band-row', new Date('2026-03-04T10:00:00'))
  d = patch(d, { needsRecalibration: true })
  d = control(d, 30, { testType: 'max', date: '2026-03-04' })
  assert.deepEqual([row(d).painReturn, row(d).rampFactor, row(d).pendingTest], [true, CONFIG.pain.returnFactor, null])
  assert.equal(buildPlan(d, 'upper', 'full', '2026-03-06').items[0].kind, 'work')
})

test('непридатне початкове калібрування — попереднє, без автоматичного підвищення; придатний тест знімає позначку', () => {
  const base = withBands()
  const r = record(base, 'band-row', 30, '2026-02-01')
  let d = applyCalibration(base, { ...r, conditions: { ...r.conditions, rested: false } })
  assert.deepEqual([row(d).provisional, row(d).pendingTest], [true, null])
  assert.ok(d.decisions.some((x) => x.code === 'CALIBRATION_PROVISIONAL'))
  assert.equal(exerciseSeries(d, 'band-row')[0].testBest, null)
  d = control(d, 22)
  assert.deepEqual([row(d).provisional, last(d)], [false, 'CONTROL_BASELINE'])
})

// ── §5 оцінки ──
test('оцінка вправи має пріоритет над загальною; біль і техніка — над усіма; перерахунок ідемпотентний', () => {
  let d = calibrate(seasoned(), 'band-curl', 18, '2026-02-01')
  d = patch(d, { successStreak: 0 })
  d = { ...d, exercises: { ...d.exercises, 'band-curl': { ...d.exercises['band-curl']!, successes: 5, lastCalibrationDate: '2026-02-20' } } }
  d = session(d, 'upper', D, (t) => t!, { id: 'r' })
  const base = d.exercises['band-curl']!.targets
  const fb: HistoryEntry['feedback'] = { 'band-row': { difficulty: 'hard' } }
  const a = reassess(d, 'r', fb, null, 'easy')
  assert.deepEqual(row(a).targets, [12, 11, 10], 'окреме «важко» сильніше за загальне «легко»')
  assert.notDeepEqual(a.exercises['band-curl']!.targets, base, 'для решти діє загальна')
  assert.deepEqual(a.history.at(-1)!.feedback, fb, 'загальна оцінка не переписує окремих')
  assert.deepEqual(reassess(a, 'r', fb, null, 'easy'), a)
  const b = reassess(a, 'r', fb, null, 'hard')
  assert.deepEqual(b.exercises['band-curl']!.targets, base)
  const c = reassess(reassess(b, 'r', fb, null, null), 'r', {}, null, null)
  assert.deepEqual([row(c).targets, c.history.length, c.decisions.length], [[12, 11, 10], d.history.length, d.decisions.length])
  const pain = reassess(d, 'r', { 'band-row': { pain: true, difficulty: 'easy' } }, null, 'easy')
  assert.equal(row(pain).painHold, true)
  const tech = reassess(d, 'r', { 'band-row': { technique: 'degraded', difficulty: 'easy' } }, null, 'easy')
  assert.deepEqual(row(tech).targets, [12, 11, 10])
  assert.equal(reassess(a, 'r', fb, 'tired').history.at(-1)!.rating, 'easy', 'інші правки зберігають загальну оцінку')
})

// ── §6 копії ──
const withPhoto = async (b: MemoryBackend, id: string, bytes: Uint8Array, d: AppData) => {
  await b.putBlob(id, new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
  return { ...d, photos: [{ id, date: D, view: 'front' as const }] }
}
const bytesOf = async (b: MemoryBackend, id: string) => [...new Uint8Array(await (await b.getBlob(id))!.arrayBuffer())]

test('відновлення копії перед імпортом: опис, перевірка, повернення даних і фото', async () => {
  const b = new MemoryBackend(), repo = new Repo(b, new Keys()); await repo.load()
  assert.equal(await repo.previousCopy(), null)
  const own = await withPhoto(b, 'ph', png(1, 2, 3), session(seasoned(), 'upper', D))
  repo.update(() => ({ ...own, revision: 0 })); await repo.flush()
  const other = new MemoryBackend()
  const incoming = await withPhoto(other, 'ph', png(9, 9, 9), calibrateDay(withBands(), 'lower', D))
  const parsed = parseBackup(JSON.stringify(await buildBackup(incoming, other, true)))
  assert.ok(parsed.ok)
  const data = (await restorePhotos(parsed.photos, b, parsed.data))!
  assert.notEqual(data.photos[0].id, 'ph', 'чуже фото з тим самим id отримує інший')
  assert.deepEqual(await bytesOf(b, 'ph'), [...png(1, 2, 3)])
  await repo.replace(data)
  const copy = (await repo.previousCopy())!
  assert.ok(copy.ok)
  assert.ok(Date.parse(copy.savedAt!) > 0)
  assert.deepEqual([copy.data.history.length, copy.data.bands.length, copy.data.calibrations.length, copy.missingPhotos], [1, 3, 1, 0])
  assert.equal(repo.data.history.length, 0, 'перегляд копії нічого не змінює')
  await repo.replace(copy.data)
  assert.equal(repo.data.history.length, 1)
  assert.deepEqual(await bytesOf(b, repo.data.photos[0].id), [...png(1, 2, 3)])
  const swapped = (await repo.previousCopy())!
  assert.ok(swapped.ok && swapped.data.calibrations.length === 4, 'замінені дані (чотири калібрування низу) стали новою копією')
})

test('помилка запису під час імпорту чи відновлення: поточні дані й стара копія цілі', async () => {
  const b = new MemoryBackend(), repo = new Repo(b, new Keys()); await repo.load()
  repo.update(() => ({ ...seasoned(), revision: 0 })); await repo.flush()
  await repo.replace(calibrateDay(withBands(), 'lower', D))
  const stored = structuredClone(b.value), copy = structuredClone(b.stashed.get('before-replace'))
  const write = b.write.bind(b)
  b.write = async () => { throw new Error('disk') }
  await assert.rejects(repo.replace(calibrateDay(withBands(), 'upper', D)))
  assert.deepEqual([b.value, b.stashed.get('before-replace')], [stored, copy])
  b.write = write
  b.stash = async () => { throw new Error('quota') }
  await assert.rejects(repo.replace(calibrateDay(withBands(), 'upper', D)))
  assert.deepEqual(b.value, stored, 'без запасної копії дані не замінюються')
})

test('пошкоджена копія не застосовується', async () => {
  const b = new MemoryBackend(), repo = new Repo(b, new Keys()); await repo.load()
  b.stashed.set('before-replace', { schemaVersion: 4, bands: 'oops' })
  const before = repo.data
  const copy = (await repo.previousCopy())!
  assert.equal(copy.ok, false)
  assert.equal(repo.data, before)
})

test('пошкоджений base64 і помилка запису фото відхиляються без наслідків', async () => {
  const source = new MemoryBackend()
  const data = await withPhoto(source, 'p1', png(4, 5, 6), seasoned())
  const backup = await buildBackup(data, source, true)
  for (const base64 of ['@@@@', 'AAA', '', 'AA=A', 'AAAA AAAA']) {
    assert.equal(parseBackup(JSON.stringify({ ...backup, photos: [{ ...backup.photos[0], base64 }] })).ok, false, base64)
  }
  assert.equal(parseBackup(JSON.stringify({ ...backup, photos: [backup.photos[0], backup.photos[0]] })).ok, false)
  const target = new MemoryBackend()
  await target.putBlob('keep', new Blob([new Uint8Array([7])], { type: 'image/jpeg' }))
  const put = target.putBlob.bind(target)
  let n = 0
  target.putBlob = async (id, blob) => { if (++n === 2) throw new Error('quota'); await put(id, blob) }
  await assert.rejects(restorePhotos([backup.photos[0], { ...backup.photos[0], id: 'p2' }], target, data))
  assert.deepEqual([...target.blobs.keys()], ['keep'])
})

// ── §7 приховані варіанти ──
function hidden(list: HiddenOption[], run: () => void) {
  HIDDEN_OPTIONS.push(...list)
  try { run() } finally { HIDDEN_OPTIONS.length = 0 }
}

test('за замовчуванням нічого не приховано', () => assert.equal(HIDDEN_OPTIONS.length, 0))

test('прихований варіант не пропонується, а історія лишається', () => {
  const ex = getExercise('pushup'), d0 = withBands()
  const trained = session(seasoned(), 'upper', D)
  hidden([{ exerciseId: 'pushup', variantId: 'standard' }, { exerciseId: 'pushup', variantId: 'decline' }], () => {
    assert.ok(!allowedVariants(ex).some((v) => v.id === 'standard'))
    assert.notEqual(suggestLoad(ex, d0.bands)!.variantId, 'standard')
    assert.equal(stepLoad(ex, { variantId: 'knees', bandId: null, setupId: 'none' }, d0.bands, 'heavier')!.variantId, 'banded')
    assert.notEqual(demoLoad(ex).variantId, 'standard')
  })
  hidden([{ exerciseId: 'band-row', variantId: 'band', setupId: 'feet' }], () => {
    const plan = buildPlan(trained, 'upper', 'full', addDays(D, 3))
    assert.deepEqual(plan.excluded.find((x) => x.exerciseId === 'band-row')?.code, 'VARIANT_HIDDEN')
    assert.equal(nextTest(trained, addDays(D, 40)), null)
    assert.equal(suggestLoad(getExercise('band-row'), d0.bands)!.setupId, 'feet-wrap')
    assert.equal(stepLoad(getExercise('band-row'), L('b1'), d0.bands, 'heavier'), null)
    assert.equal(exerciseSeries(trained, 'band-row')[0].work.length, 1)
    assert.ok(validateData(trained).ok)
  })
  hidden([{ exerciseId: 'band-row', setupId: 'feet' }], () => {
    assert.equal(isLoadAllowed(getExercise('band-row'), L('b1')), false)
  })
  assert.equal(buildPlan(trained, 'upper', 'full', addDays(D, 3)).items.length, 1)
})

test('прихований варіант не стає запланованим тестом', () => {
  const d = patch(seasoned(), { pendingTest: { load: L('b2'), reason: 'heavier' } })
  hidden([{ exerciseId: 'band-row', variantId: 'band' }], () => assert.equal(buildPlan(d, 'upper', 'full', D).items.length, 0))
})

test('чужа демонстрація не показується як запасна', () => {
  assert.equal(resolveMedia('band-curl', L('b1', 'under-one-foot')).kind, 'placeholder')
  assert.equal(resolveMedia('band-squat', { variantId: 'bodyweight', bandId: null, setupId: 'none' }).kind, 'placeholder')
})

// ── міграція ──
test('дані UX.2 (v3) оновлюються: повернення після болю, попереднє калібрування, активне тренування', async () => {
  const raw = JSON.parse(readFileSync(new URL('./data-v3.json', import.meta.url), 'utf8'))
  assert.equal(raw.schemaVersion, 3)
  const b = new MemoryBackend(); b.value = raw
  const repo = new Repo(b, new Keys())
  assert.equal((await repo.load()).status, 'ok')
  const d = repo.data
  assert.equal(d.exercises['band-squat']!.painReturn, true)
  assert.equal(d.exercises['band-curl']!.provisional, true)
  assert.equal(d.exercises['band-row']!.provisional, false)
  assert.deepEqual([d.active!.endedEarly, d.active!.results.length, d.history.length], [false, 1, raw.history.length])
  assert.ok(d.history.every((h) => h.rating === null && h.endedEarly === false))
  assert.ok(b.stashed.has('before-upgrade-v3'))
  assert.ok(parseBackup(JSON.stringify({ format: 'sport-backup', version: 3, data: raw, photos: [] })).ok)
})
