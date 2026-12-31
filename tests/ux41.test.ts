/** UX.4.1: стандартні резинки в наявному каталозі. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import type { AppData, Band } from '../src/domain/types.ts'
import { DEFAULT_BANDS, sameBand, seedBands } from '../src/domain/defaultBands.ts'
import { emptyData, SCHEMA_VERSION } from '../src/storage/schema.ts'
import { validateData } from '../src/storage/validate.ts'
import { MemoryBackend } from '../src/storage/backend.ts'
import { Repo, MIRROR_KEY } from '../src/storage/repo.ts'
import { buildBackup, parseBackup } from '../src/storage/backup.ts'
import { upgrade } from '../src/storage/migrate.ts'
import { removeBand, saveBand } from '../src/app/ops.ts'
import { stepLoad, suggestLoad, isHarder } from '../src/domain/load.ts'
import { getExercise, EXERCISES } from '../src/domain/catalog.ts'
import { isSetupAllowed } from '../src/domain/availability.ts'
import { buildPlan } from '../src/engine/planner.ts'
import { bandRange, bandSpecs } from '../src/ui/format.ts'
import { band, calibrate, calibrateDay, pinProgram } from './fixtures.ts'

pinProgram()

class Keys {
  map = new Map<string, string>()
  getItem = (k: string) => this.map.get(k) ?? null
  setItem = (k: string, v: string) => { this.map.set(k, v) }
  removeItem = (k: string) => { this.map.delete(k) }
}
const IDS = DEFAULT_BANDS.map((b) => b.id)
const ids = (d: AppData) => d.bands.map((b) => b.id)
const open = async (backend = new MemoryBackend(), keys = new Keys()) => {
  const repo = new Repo(backend, keys)
  const loaded = await repo.load()
  assert.equal(loaded.status, 'ok')
  await repo.flush()
  return { repo, backend, keys }
}
/** Дані, як їх записав би UX.4: без позначки стандартних резинок. */
const ux4 = (): AppData => {
  let d: AppData = { ...emptyData(new Date('2026-01-01T10:00:00Z')), bands: [band('own1', { name: 'Моя', color: '#ffd43b' })] }
  d = calibrate(d, 'band-row', 16, '2026-03-01')
  return d
}
const stored = (b: MemoryBackend) => b.value as AppData

test('каталог: чотири резинки з відомими характеристиками, невідоме порожнє', () => {
  assert.deepEqual(DEFAULT_BANDS.map((b) => [b.name, b.widthMm, b.resistance!.min, b.resistance!.max, b.resistance!.unit]), [
    ['Червона', 13, 7, 16, 'kg'], ['Чорна', 22, 11, 30, 'kg'], ['Фіолетова', 32, 16, 45, 'kg'], ['Зелена', 45, 25, 65, 'kg'],
  ])
  assert.deepEqual(IDS, ['pb-13-red', 'pb-22-black', 'pb-32-purple', 'pb-45-green'])
  for (const b of DEFAULT_BANDS) {
    assert.deepEqual([b.maker, b.lengthCm, b.lengthKind, b.thicknessMm, b.resistance!.conditions, b.status, b.condition, b.photoId], ['', null, 'unknown', null, '', 'available', 'unknown', null])
    assert.match(b.notes, /плоска замкнена петля/)
  }
})

test('чистий перший запуск: резинки доступні одразу й переживають перезапуск без дублікатів', async () => {
  const { repo, backend, keys } = await open()
  assert.deepEqual(ids(repo.data), IDS)
  assert.equal(validateData(repo.data).ok, true)
  assert.deepEqual(repo.data.exercises, {})
  assert.deepEqual(repo.data.calibrations, [])
  repo.update((d) => ({ ...d, settings: { ...d.settings, sound: false } }))
  await repo.flush()
  for (let i = 0; i < 3; i++) assert.deepEqual(ids((await open(backend, keys)).repo.data), IDS)
})

test('калібрування можливе одразу: стартова пропозиція — найлегша, без калібрування вправи в план не входять', async () => {
  const { repo } = await open()
  for (const ex of EXERCISES.filter((e) => e.variants.find((v) => v.id === e.defaultVariant)!.usesBand)) {
    assert.equal(suggestLoad(ex, repo.data.bands)!.bandId, 'pb-13-red', ex.id)
  }
  assert.equal(buildPlan(repo.data, 'upper', 'full', '2026-03-01').items.length, 0)
})

test('порядок складності: червона → чорна → фіолетова → зелена в наявному алгоритмі', async () => {
  const { repo } = await open()
  const ex = getExercise('band-row'), bands = repo.data.bands
  let load = suggestLoad(ex, bands)!
  const path = [load.bandId]
  for (let i = 0; i < 3; i++) { load = stepLoad(ex, load, bands, 'heavier')!; path.push(load.bandId) }
  assert.deepEqual(path, IDS)
})

test('заявлений опір не впливає на алгоритм', () => {
  const swapped = seedBands(emptyData()).bands.map((b) => ({ ...b, resistance: null }))
  const ex = getExercise('band-row')
  assert.equal(isHarder(ex, { variantId: 'band', bandId: IDS[0], setupId: 'feet' }, { variantId: 'band', bandId: IDS[1], setupId: 'feet' }, swapped), true)
})

test('оновлення з UX.4: резинки додано, калібрування, історія, налаштування без змін', async () => {
  const before = calibrateDay({ ...emptyData(new Date('2026-01-01T10:00:00Z')), bands: [band('b1'), band('b2')] }, 'upper', '2026-03-01')
  before.settings = { ...before.settings, sound: false, volume: 0.3 }
  assert.equal(before.seededBands, undefined)
  const backend = new MemoryBackend()
  backend.value = structuredClone(before)
  const { repo } = await open(backend)
  const after = stored(backend)
  assert.deepEqual(after.bands.filter((b) => !IDS.includes(b.id)), before.bands)
  assert.deepEqual(ids(after).filter((x) => IDS.includes(x)), IDS)
  for (const k of ['settings', 'calibrations', 'exercises', 'history', 'decisions', 'active', 'measurements', 'photos'] as const) assert.deepEqual(after[k], before[k], k)
  assert.deepEqual(after.seededBands, IDS)
  assert.equal(after.schemaVersion, SCHEMA_VERSION)
  assert.equal(repo.data.bands.length, 6)
})

test('реальні дані попередньої версії (v4) отримують резинки під час міграції', async () => {
  const raw = JSON.parse(fs.readFileSync(new URL('./data-v4.json', import.meta.url), 'utf8'))
  const backend = new MemoryBackend()
  backend.value = structuredClone(raw)
  await open(backend)
  const after = stored(backend), plain = upgrade(structuredClone(raw)) as AppData
  assert.deepEqual(after.calibrations, plain.calibrations)
  assert.deepEqual(after.history, plain.history)
  assert.deepEqual(after.bands.filter((b) => !IDS.includes(b.id)), plain.bands)
  assert.deepEqual(after.seededBands, IDS)
  assert.deepEqual(backend.stashed.get('before-upgrade-v4'), raw, 'копія до оновлення — без доданих резинок')
})

test('власні такі самі резинки не дублюються й не змінюються; решту впорядковано за шириною', () => {
  const red = band('mine-red', { name: 'моя червона', color: '#E5383B' })
  const purple = band('mine-purple', { color: '#222222', widthMm: 32, resistance: { min: 16, max: 45, unit: 'kg', conditions: 'з пакування' } })
  const d = seedBands({ ...emptyData(), bands: [red, purple] })
  assert.deepEqual(ids(d), ['mine-red', 'pb-22-black', 'mine-purple', 'pb-45-green'])
  assert.deepEqual(d.bands[0], red)
  assert.deepEqual(d.bands[2], purple)
  assert.deepEqual(d.seededBands, IDS)
})

test('лише важка власна резинка без характеристик: легші стають перед нею', () => {
  const green = band('mine-green', { color: '#37b24d' })
  assert.deepEqual(ids(seedBands({ ...emptyData(), bands: [green] })), ['pb-13-red', 'pb-22-black', 'pb-32-purple', 'mine-green'])
})

test('суперечливі характеристики того самого кольору — це інша резинка', () => {
  const std = DEFAULT_BANDS[0]
  assert.equal(sameBand(band('x', { color: std.color, widthMm: 22 }), std), false)
  assert.equal(sameBand(band('x', { color: std.color, resistance: { min: 10, max: 35, unit: 'kg', conditions: '' } }), std), false)
  assert.equal(sameBand(band('x', { color: std.color, resistance: { min: 7, max: 16, unit: 'lb', conditions: '' } }), std), false)
  assert.equal(sameBand(band('x', { color: '#888888', widthMm: 13 }), std), false)
})

test('одна власна резинка не зараховується за дві стандартні; повторний виклик нічого не робить', () => {
  const d = seedBands({ ...emptyData(), bands: [band('one', { color: '#e5383b' })] })
  assert.equal(d.bands.length, 4)
  assert.equal(seedBands(d), d)
})

test('видалена, архівована чи вимкнена стандартна резинка не повертається', async () => {
  const { repo, backend, keys } = await open()
  repo.update((d) => calibrate(d, 'band-row', 16, '2026-03-01'))
  repo.update((d) => removeBand(d, 'pb-45-green')) // без історії — видаляється
  repo.update((d) => removeBand(d, 'pb-13-red')) // з калібруванням — в архів
  repo.update((d) => saveBand(d, { ...d.bands.find((b) => b.id === 'pb-22-black')!, status: 'unavailable' }))
  await repo.flush()
  const again = (await open(backend, keys)).repo.data
  assert.deepEqual(again.bands.map((b) => [b.id, b.status]), [['pb-13-red', 'archived'], ['pb-22-black', 'unavailable'], ['pb-32-purple', 'available']])
  assert.equal(suggestLoad(getExercise('band-row'), again.bands)!.bandId, 'pb-32-purple')
})

test('архівована власна резинка того самого кольору не замінюється стандартною', () => {
  const d = seedBands({ ...emptyData(), bands: [band('old', { color: '#e5383b', status: 'archived' })] })
  assert.equal(d.bands.some((b) => b.id === 'pb-13-red'), false)
})

test('видалення всіх резинок зберігається після перезапуску', async () => {
  const { repo, backend, keys } = await open()
  repo.update((d) => IDS.reduce(removeBand, d))
  await repo.flush()
  assert.deepEqual((await open(backend, keys)).repo.data.bands, [])
})

test('редагування стандартної резинки зберігається після перезапуску', async () => {
  const { repo, backend, keys } = await open()
  const mine: Band = { ...repo.data.bands[0], name: 'Червона моя', lengthCm: 208, resistance: { min: 8, max: 15, unit: 'kg', conditions: '' } }
  repo.update((d) => saveBand(d, mine))
  await repo.flush()
  const again = (await open(backend, keys)).repo.data
  assert.deepEqual(again.bands[0], mine)
  assert.equal(again.bands.length, 4)
})

test('експорт та імпорт: видалення й редагування переносяться, дублікатів нема', async () => {
  const { repo, backend } = await open()
  repo.update((d) => saveBand(removeBand(d, 'pb-45-green'), { ...d.bands[0], name: 'Змінена' }))
  await repo.flush()
  const parsed = parseBackup(JSON.stringify(await buildBackup(repo.data, backend, true)))
  assert.ok(parsed.ok)
  const other = await open()
  await other.repo.replace(parsed.data)
  assert.deepEqual(other.repo.data.bands, repo.data.bands)
  const previous = other.backend.stashed.get('before-replace')
  await other.repo.replace(parsed.data)
  assert.deepEqual(other.backend.stashed.get('before-replace'), previous, 'повторний імпорт не затирає запасну копію')
})

test('імпорт копії UX.4 додає стандартні резинки, не чіпаючи вміст; повторний імпорт їх не множить', async () => {
  const old = ux4()
  const parsed = parseBackup(JSON.stringify(await buildBackup(old, new MemoryBackend(), false)))
  assert.ok(parsed.ok)
  const { repo, backend } = await open()
  await repo.replace(parsed.data)
  assert.equal(repo.data.bands.length, 5)
  assert.deepEqual(repo.data.calibrations, old.calibrations)
  const previous = backend.stashed.get('before-replace')
  await repo.replace(parsed.data)
  assert.equal(repo.data.bands.length, 5)
  assert.deepEqual(backend.stashed.get('before-replace'), previous)
})

test('оновлення не губить незавершене тренування з дзеркала', async () => {
  const d = { ...ux4(), revision: 3 }
  const backend = new MemoryBackend(), keys = new Keys()
  backend.value = structuredClone(d)
  const { createWorkout } = await import('../src/workout/machine.ts')
  const plan = buildPlan(d, 'upper', 'full', '2026-03-02')
  assert.ok(plan.items.length)
  keys.setItem(MIRROR_KEY, JSON.stringify({ revision: 4, active: createWorkout('w1', plan, 10, Date.parse('2026-03-02T10:00:00Z')) }))
  await open(backend, keys)
  assert.equal(stored(backend).active!.id, 'w1')
  assert.equal(stored(backend).bands.length, 5)
})

test('перевірка даних: позначка необов’язкова, але лише список ідентифікаторів', () => {
  assert.equal(validateData(emptyData()).ok, true)
  assert.equal(validateData({ ...emptyData(), seededBands: 'так' }).ok, false)
  assert.equal(validateData({ ...emptyData(), seededBands: [''] }).ok, false)
})

test('підписи: діапазон і ширина, невідоме не вигадується', () => {
  assert.equal(bandSpecs(DEFAULT_BANDS[0]).replace(/\s/g, ' '), '7–16 кг · 13 мм')
  assert.equal(bandSpecs(band('x')), '')
  assert.equal(bandRange(band('x', { resistance: { min: null, max: 20, unit: 'lb', conditions: '' } })).replace(/\s/g, ' '), 'до 20 lb')
})

test('одноручний жим лишається прихованим', () => {
  assert.equal(isSetupAllowed(getExercise('band-press'), 'band', 'under-one-foot-single-arm'), false)
})
