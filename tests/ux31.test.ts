/** UX.3.1: відтворення та регресія чотирьох потенційних дефектів. */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { AppData, ExerciseState, HistoryEntry, Load } from '../src/domain/types.ts'
import { addDays } from '../src/domain/dates.ts'
import { applyCalibration, recentWorkSuccess } from '../src/engine/calibration.ts'
import { exerciseSeries, loadHistory } from '../src/engine/stats.ts'
import { resumeAfterPain, saveBand } from '../src/app/ops.ts'
import { reassess } from '../src/workout/finalize.ts'
import { loadKey } from '../src/domain/load.ts'
import { MemoryBackend } from '../src/storage/backend.ts'
import { Repo, type KeyStore } from '../src/storage/repo.ts'
import { importBackup, restorePhotos, verifyPhotos, type Backup } from '../src/storage/backup.ts'
import { LocalStorageBackend } from '../src/storage/backend.ts'
import { validateData } from '../src/storage/validate.ts'
import { EXERCISES } from '../src/domain/catalog.ts'
import { HIDDEN_OPTIONS, isLoadAllowed } from '../src/domain/availability.ts'
import { stepLoad, suggestLoad } from '../src/domain/load.ts'
import { buildPlan, nextTest } from '../src/engine/planner.ts'
import { calibrate, calibrateDay, png, record, session, withBands, pinProgram } from './fixtures.ts'

pinProgram()

const D = '2026-03-02'
class Keys implements KeyStore {
  m = new Map<string, string>()
  getItem(k: string) { return this.m.get(k) ?? null }
  setItem(k: string, v: string) { this.m.set(k, v) }
  removeItem(k: string) { this.m.delete(k) }
}
const L = (bandId: string, setupId = 'feet'): Load => ({ variantId: 'band', bandId, setupId })
const row = (d: AppData) => d.exercises['band-row']!
const patch = (d: AppData, p: Partial<ExerciseState>): AppData => ({ ...d, exercises: { ...d.exercises, 'band-row': { ...row(d), ...p } } })
const seasoned = (value = 18) => patch(calibrate(withBands(), 'band-row', value, '2026-02-01'), { successes: 5, lastPerformed: '2026-02-27', lastCalibrationDate: '2026-02-20' })
const monthly = (d: AppData, value: number, date = '2026-03-20') => applyCalibration(d, record(d, 'band-row', value, date, { testType: 'monthly', load: row(d).load }))
const key = (d: AppData) => loadKey(row(d).load)

// ── 1. фотографії ──
const photo = (bytes: Uint8Array, type = 'image/png', id = 'p'): Backup['photos'][number] => ({ id, type, base64: Buffer.from(bytes).toString('base64') })
const good = png(200, 10, 10)
const BROKEN: [string, Backup['photos'][number]][] = [
  ['довільні байти', photo(new Uint8Array([1, 2, 3, 250]), 'image/jpeg')],
  ['текст замість зображення', photo(new TextEncoder().encode('<html>not an image</html>'), 'image/jpeg')],
  ['обрізаний PNG', photo(good.slice(0, good.length - 20))],
  ['пошкоджений вміст PNG', photo(good.map((x, i) => (i === good.length - 20 ? x ^ 255 : x)))],
  ['MIME не відповідає вмісту', photo(good, 'image/jpeg')],
  ['обрізаний JPEG', photo(new Uint8Array([255, 216, 255, 224, 0, 16, 74, 70, 73, 70]), 'image/jpeg')],
  ['обрізаний WebP', photo(new Uint8Array([82, 73, 70, 70, 200, 0, 0, 0, 87, 69, 66, 80]), 'image/webp')],
]
for (const [name, bad] of BROKEN) {
  test(`фото: ${name} — відхиляється до будь-якого запису`, async () => {
    const b = new MemoryBackend()
    await assert.rejects(restorePhotos([photo(good, 'image/png', 'ok'), { ...bad, id: 'bad' }], b))
    assert.equal(b.blobs.size, 0)
  })
}
test('фото: справжнє зображення приймається', async () => {
  const b = new MemoryBackend()
  await restorePhotos([photo(good)], b)
  assert.equal(b.blobs.size, 1)
})

// ── 2. копія перед імпортом ──
const stored = async () => {
  const b = new MemoryBackend(), keys = new Keys(), repo = new Repo(b, keys); await repo.load()
  repo.update(() => ({ ...seasoned(), revision: 0 })); await repo.flush()
  return { b, repo, keys }
}
const incoming = () => calibrateDay(withBands(), 'lower', D)

for (const failing of ['before-replace', 'before-replace-pending']) {
  test(`копія: помилка збереження «${failing}» не лишає імпорт напівзастосованим`, async () => {
    const { b, repo } = await stored()
    await repo.replace(incoming()); await repo.replace(seasoned(12))
    const data = structuredClone(b.value), copy = structuredClone(b.stashed.get('before-replace'))
    const stash = b.stash.bind(b)
    b.stash = async (name, v) => { if (name === failing) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e } await stash(name, v) }
    let failed = false
    await repo.replace(calibrateDay(withBands(), 'upper', D)).catch(() => { failed = true })
    if (failed) {
      // «імпорт не вдався» має бути правдою: і сховище, і пам'ять, і стара копія без змін
      assert.deepEqual(b.value, data)
      assert.deepEqual(b.stashed.get('before-replace'), copy)
      assert.equal(repo.data.revision, (data as AppData).revision)
    } else {
      const previous = await repo.previousCopy()
      assert.ok(previous?.ok)
      assert.deepEqual(previous.data.calibrations, (data as AppData).calibrations, 'копія — саме те, що було перед імпортом')
    }
    // після зникнення помилки все працює
    b.stash = stash
    await repo.replace(incoming())
    assert.ok((await repo.previousCopy())?.ok)
  })
}

test('копія: незаписані зміни не губляться, якщо імпорт не вдався', async () => {
  const { b, repo } = await stored()
  const write = b.write.bind(b)
  b.write = async () => { throw new Error('disk') }
  repo.update((d) => ({ ...d, lastBackupAt: 'unsaved' })); await repo.flush()
  await assert.rejects(repo.replace(incoming()))
  assert.equal(repo.unsaved, true)
  b.write = write; await repo.flush()
  assert.equal((b.value as AppData).lastBackupAt, 'unsaved')
})

test('копія: якщо незаписані зміни так і не вдалось записати, у копію йдуть саме вони', async () => {
  const { b, repo } = await stored()
  const write = b.write.bind(b)
  let calls = 0
  b.write = async (...args) => { if (++calls === 1) throw new Error('quota'); return write(...args) }
  repo.update((d) => ({ ...d, lastBackupAt: 'latest' })); await new Promise((r) => setTimeout(r, 5))
  b.write = async (...args) => { if (args[0].lastBackupAt === 'latest') throw new Error('quota'); return write(...args) }
  await repo.replace(incoming())
  const previous = await repo.previousCopy()
  assert.ok(previous?.ok && previous.data.lastBackupAt === 'latest')
})

// ── 3. recentWorkSuccess ──
const fail = (t: number | null) => t! - 2
test('останні тренування: скорочені не враховуються', () => {
  const d = session(seasoned(), 'upper', D, fail, { mode: 'short' })
  assert.equal(recentWorkSuccess(d, 'band-row', key(d)), null)
})
for (const [name, change] of [
  ['достроково завершене', (h: HistoryEntry) => ({ ...h, endedEarly: true })],
  ['з болем', (h: HistoryEntry) => ({ ...h, feedback: { 'band-row': { pain: true } } })],
  ['з порушеною технікою', (h: HistoryEntry) => ({ ...h, feedback: { 'band-row': { technique: 'degraded' as const } } })],
  ['з повідомленою втомою', (h: HistoryEntry) => ({ ...h, wellbeing: 'tired' as const })],
] as const) {
  test(`останні тренування: ${name} не враховується`, () => {
    const done = session(seasoned(), 'upper', D, fail)
    assert.equal(recentWorkSuccess(done, 'band-row', key(done)), false)
    const d = { ...done, history: [change(done.history[0])] }
    assert.equal(recentWorkSuccess(d, 'band-row', key(d)), null)
  })
}
test('останні тренування: непридатні пропускаються, враховується давніше придатне', () => {
  let d = session(seasoned(), 'upper', D)
  d = session(d, 'upper', addDays(D, 3), fail, { mode: 'short' })
  d = session(d, 'upper', addDays(D, 6), fail, { mode: 'short' })
  assert.equal(recentWorkSuccess(d, 'band-row', key(d)), true)
})
test('наслідок: невдале скорочене тренування не робить малий спад причиною полегшення', () => {
  const d = monthly(session(seasoned(), 'upper', D, fail, { mode: 'short' }), 17)
  assert.deepEqual([row(d).rampFactor, d.decisions.at(-1)!.code], [null, 'CONTROL_DIP_HOLD'])
})

// ── 4. заблоковані й непридатні тести в історії максимумів ──
const blocked = () => {
  let d = session(seasoned(18), 'upper', D, (t) => t!, { id: 'pain' })
  d = reassess(d, 'pain', { 'band-row': { pain: true } }, null)
  return applyCalibration(d, record(d, 'band-row', 40, '2026-03-04', { testType: 'max', load: L('b1') }))
}
test('заблокований тест не входить у контрольні максимуми', () => {
  const d = blocked()
  assert.equal(d.decisions.at(-1)!.code, 'PAIN_CALIBRATION_BLOCKED')
  assert.equal(exerciseSeries(d, 'band-row')[0].testBest!.value, 18)
})
test('заблокований тест не впливає на наступне рішення', () => {
  let d = resumeAfterPain(blocked(), 'band-row', new Date('2026-03-05T10:00:00'))
  d = session(d, 'upper', '2026-03-06')
  d = monthly(d, 18, '2026-04-06')
  assert.deepEqual([row(d).rampFactor, d.decisions.at(-1)!.code], [null, 'CONTROL_CONFIRMED'])
  assert.match(d.decisions.at(-1)!.detail, /18 → 18/)
})
test('заблокований тест іншою резинкою не показується як зміна навантаження', () => {
  let d = session(seasoned(18), 'upper', D, (t) => t!, { id: 'pain' })
  d = reassess(d, 'pain', { 'band-row': { pain: true } }, null)
  d = applyCalibration(d, record(d, 'band-row', 40, '2026-03-04', { testType: 'max', load: L('b3') }))
  assert.deepEqual(loadHistory(d, 'band-row').map((x) => x.load.bandId), ['b1'])
  assert.equal(exerciseSeries(d, 'band-row').find((s) => s.load.bandId === 'b3')?.testBest ?? null, null)
})
test('непридатний тест не стає базою порівняння', () => {
  const base = seasoned(18)
  const tired = record(base, 'band-row', 40, '2026-03-04', { testType: 'monthly', load: L('b1') })
  let d = applyCalibration(base, { ...tired, conditions: { ...tired.conditions, rested: false } })
  d = monthly(d, 18, '2026-04-06')
  assert.match(d.decisions.at(-1)!.detail, /18 → 18/)
})
test('максимуми старої гуми не порівнюються з новою під тим самим ідентифікатором', () => {
  let d = seasoned(25)
  d = saveBand(d, { ...d.bands[0], widthMm: 30 }, true, new Date('2026-03-01T10:00:00'))
  d = applyCalibration(d, record(d, 'band-row', 15, '2026-03-02', { testType: 'submax', load: L('b1') }))
  d = monthly(d, 18, '2026-04-06')
  assert.equal(d.decisions.at(-1)!.code, 'CONTROL_BASELINE')
  assert.equal(exerciseSeries(d, 'band-row')[0].testBest!.value, 18)
})

test('фото: відмова справжнього декодера зупиняє імпорт до запису', async () => {
  const b = new MemoryBackend()
  let n = 0
  const decode = async () => { if (++n === 2) throw new Error('not decodable') }
  await assert.rejects(restorePhotos([photo(good, 'image/png', 'a'), photo(png(1), 'image/png', 'b')], b, undefined, [], decode), /Пошкоджені фотографії/)
  assert.equal(b.blobs.size, 0)
  await verifyPhotos([photo(good)], async () => {})
})

test('імпорт: якщо дані не записались, нові фото прибираються, наявні лишаються', async () => {
  const { b, repo } = await stored()
  await b.putBlob('mine', new Blob([new Uint8Array(png(7))], { type: 'image/png' }))
  const before = structuredClone(b.value)
  b.write = async () => { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e }
  const parsed = { data: incoming(), photos: [photo(png(1), 'image/png', 'new1'), photo(png(2), 'image/png', 'mine')] }
  await assert.rejects(importBackup(parsed, b, (d) => repo.replace(d)), /full/)
  assert.deepEqual([...b.blobs.keys()], ['mine'])
  assert.deepEqual(b.value, before)
})

test('localStorage (запасне сховище): брак місця повертає і дані, і стару копію', async () => {
  const m = new Map<string, string>()
  let limit = false
  const store = {
    getItem: (k: string) => m.get(k) ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { if (limit && k === 'sport.v2') { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e } m.set(k, v) },
  }
  const repo = new Repo(new LocalStorageBackend(store), new Keys()); await repo.load()
  repo.update(() => ({ ...seasoned(), revision: 0 })); await repo.flush()
  await repo.replace(incoming()); await repo.replace(seasoned(12))
  const snapshot = new Map(m)
  limit = true
  await assert.rejects(repo.replace(calibrateDay(withBands(), 'upper', D)), /full/)
  assert.deepEqual([...m].sort(), [...snapshot].sort())
  limit = false
  await repo.replace(incoming())
  assert.ok((await repo.previousCopy())?.ok)
})

test('заблокований запис зберігається в історії з позначкою й проходить перевірку даних', () => {
  const d = blocked()
  assert.equal(d.calibrations.at(-1)!.excluded, 'blocked')
  assert.ok(validateData(d).ok)
  // дані UX.3 без позначки: виняток видно з рішення
  const old = { ...d, calibrations: d.calibrations.map(({ excluded: _, ...c }) => c) }
  assert.equal(exerciseSeries(old, 'band-row')[0].testBest!.value, 18)
})

// ── приховані варіанти: перевірка перед інтеграцією ──
test('жоден прихований варіант чи спосіб не пропонується; історія й калібрування лишаються', () => {
  const bands = withBands().bands
  let d = calibrateDay(calibrateDay(withBands(), 'upper', '2026-02-01'), 'lower', '2026-02-01')
  d = session(session(d, 'upper', D), 'lower', addDays(D, 1))
  const snapshot = structuredClone(d)
  for (const ex of EXERCISES) {
    for (const v of ex.variants) {
      for (const setupId of [undefined, ...(v.usesBand ? ex.setups.map((x) => x.id) : [])]) {
        HIDDEN_OPTIONS.push({ exerciseId: ex.id, variantId: v.id, setupId })
        try {
          const suggested = suggestLoad(ex, bands)
          if (suggested) assert.ok(isLoadAllowed(ex, suggested), `${ex.id} suggest`)
          for (const other of ex.variants) {
            for (const s of other.usesBand ? ex.setups.map((x) => x.id) : ['none']) {
              for (const dir of ['heavier', 'lighter'] as const) {
                const next = stepLoad(ex, { variantId: other.id, bandId: other.usesBand ? 'b2' : null, setupId: s }, bands, dir)
                if (next) assert.ok(isLoadAllowed(ex, next), `${ex.id} ${dir} from ${other.id}/${s} → ${next.variantId}/${next.setupId}`)
              }
            }
          }
          for (const type of ['upper', 'lower'] as const) {
            for (const item of buildPlan(d, type, 'full', addDays(D, 40)).items) {
              assert.ok(isLoadAllowed(EXERCISES.find((x) => x.id === item.exerciseId)!, item.load))
            }
          }
          const t = nextTest(d, addDays(D, 40))
          if (t) assert.ok(isLoadAllowed(EXERCISES.find((x) => x.id === t.exerciseId)!, t.load))
          assert.deepEqual(d, snapshot)
        } finally { HIDDEN_OPTIONS.length = 0 }
      }
    }
  }
  // після повернення доступності все працює як раніше
  assert.equal(buildPlan(d, 'upper', 'full', addDays(D, 3)).items.length, 6)
})
