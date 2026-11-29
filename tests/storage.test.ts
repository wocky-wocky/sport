import test from 'node:test'
import assert from 'node:assert/strict'
import { MemoryBackend, LocalStorageBackend } from '../src/storage/backend.ts'
import { Repo, MIRROR_KEY, type KeyStore } from '../src/storage/repo.ts'
import { migrateV1, V1_KEY } from '../src/storage/migrate.ts'
import { validateData } from '../src/storage/validate.ts'
import { buildBackup, parseBackup, restorePhotos } from '../src/storage/backup.ts'
import { emptyData } from '../src/storage/schema.ts'
import { createWorkout, reduce } from '../src/workout/machine.ts'
import { buildPlan } from '../src/engine/planner.ts'
import { moveBand, removeBand, reminders } from '../src/app/ops.ts'
import { calibrate, calibrateDay, png, session, withBands } from './fixtures.ts'

class Keys implements KeyStore {
  m = new Map<string, string>()
  getItem(k: string) { return this.m.get(k) ?? null }
  setItem(k: string, v: string) { this.m.set(k, v) }
  removeItem(k: string) { this.m.delete(k) }
}
const V1 = {
  profile: { name: 'FIXTURE', heightCm: 170, weightKg: 70 },
  maxes: { pushup: { value: 20, band: 'none', date: '2026-01-05' } },
  logs: [{ id: 'a', exId: 'pushup', date: '2026-01-06', reps: 12, band: 'none' }, { id: 'b', exId: 'band-bridge', date: '2026-01-06', reps: 15, band: 'medium' }],
  sessions: [{ id: 's', date: '2026-01-06', sec: 900, sets: 2, reps: 27 }],
}
const busy = () => session(calibrateDay(withBands(), 'upper', '2026-03-01'), 'upper', '2026-03-02')

test('дані з реальних сценаріїв проходять перевірку', () => {
  const r = validateData(busy())
  assert.ok(r.ok, r.ok ? '' : r.errors.join('\n'))
})

test('міграція v1: історія збережена, максимуми не видаються за калібрування', async () => {
  const keys = new Keys(); keys.setItem(V1_KEY, JSON.stringify(V1))
  const repo = new Repo(new MemoryBackend(), keys)
  const r = await repo.load()
  assert.ok(r.status === 'ok' && r.migrated)
  assert.equal(repo.data.history[0].sets.length, 2)
  assert.equal(repo.data.legacy!.maxes[0].value, 20)
  assert.equal(repo.data.calibrations.length, 0)
  assert.equal(repo.data.measurements.length, 0)
  assert.equal(keys.getItem(V1_KEY), JSON.stringify(V1), 'старі дані не видалено')
  assert.ok(validateData(repo.data).ok)
  const again = new Repo(repo.backend, keys); await again.load()
  assert.equal(again.data.history.length, 1)
})

test('пошкоджені дані не перезаписуються', async () => {
  const b = new MemoryBackend(); b.value = { schemaVersion: 2, revision: 3, bands: 'oops' }
  const r = await new Repo(b, new Keys()).load()
  assert.equal(r.status, 'corrupt')
  assert.deepEqual(b.value, { schemaVersion: 2, revision: 3, bands: 'oops' })
  assert.equal(b.stashed.size, 1)
})

test('активне тренування відновлюється з дзеркала, якщо запис у БД не встиг', async () => {
  const b = new MemoryBackend(), keys = new Keys()
  const repo = new Repo(b, keys); await repo.load()
  repo.update(() => ({ ...busy(), revision: 0 })); await repo.flush()
  const stale = structuredClone(b.value)
  const plan = buildPlan(repo.data, 'upper', 'full', '2026-03-05')
  repo.update((d) => ({ ...d, active: createWorkout('live', plan, 10, 1000) }))
  repo.update((d) => ({ ...d, active: reduce(d.active!, { type: 'WARMUP_DONE' }, 2000) }))
  await repo.flush()
  b.value = stale
  const next = new Repo(b, keys); await next.load()
  assert.equal(next.data.active?.phase, 'preparation')
  assert.ok(keys.getItem(MIRROR_KEY))
})

test('конфлікт двох вкладок: друга не затирає першу', async () => {
  const b = new MemoryBackend()
  const a = new Repo(b, new Keys()), c = new Repo(b, new Keys())
  await a.load(); a.update((d) => ({ ...d, lastBackupAt: 'x' })); await a.flush()
  await c.load()
  a.update((d) => ({ ...d, lastBackupAt: 'from-a' })); await a.flush()
  const errors: string[] = []; c.onError = (e) => errors.push(e)
  c.update((d) => ({ ...d, lastBackupAt: 'from-c' })); await c.flush()
  assert.deepEqual(errors, ['conflict'])
  assert.equal(c.data.lastBackupAt, 'from-a')
})

test('нестача місця повідомляється', async () => {
  const keys = new Keys()
  const backend = new LocalStorageBackend({ getItem: () => null, setItem: () => { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e } })
  const repo = new Repo(backend, keys); await repo.load()
  const errors: string[] = []; repo.onError = (e) => errors.push(e)
  repo.update((d) => ({ ...d, lastBackupAt: 'x' })); await repo.flush()
  assert.deepEqual(errors, ['quota'])
})

test('експорт та імпорт з фото', async () => {
  const b = new MemoryBackend()
  await b.putBlob('p1', new Blob([new Uint8Array(png(1, 2, 3))], { type: 'image/png' }))
  const data = { ...busy(), photos: [{ id: 'p1', date: '2026-03-02', view: 'front' as const }] }
  const text = JSON.stringify(await buildBackup(data, b, true))
  const parsed = parseBackup(text)
  assert.ok(parsed.ok, parsed.ok ? '' : parsed.error)
  assert.deepEqual(parsed.data, data)
  const target = new MemoryBackend(); await restorePhotos(parsed.photos, target)
  assert.deepEqual([...new Uint8Array(await (await target.getBlob('p1'))!.arrayBuffer())], [...png(1, 2, 3)])
  assert.equal(parseBackup(JSON.stringify(await buildBackup(data, b, false))).ok, true)
})

test('імпорт відхиляє чуже, новіше та пошкоджене; приймає стару версію', () => {
  assert.equal(parseBackup('{').ok, false)
  assert.equal(parseBackup('{"a":1}').ok, false)
  assert.equal(parseBackup(JSON.stringify({ format: 'sport-backup', version: 99, data: emptyData() })).ok, false)
  assert.equal(parseBackup(JSON.stringify({ format: 'sport-backup', version: 2, data: { ...emptyData(), bands: [{}] } })).ok, false)
  const bad = withBands(); bad.bands[0].color = 'url(x)'
  assert.equal(parseBackup(JSON.stringify({ format: 'sport-backup', version: 2, data: bad })).ok, false)
  const old = parseBackup(JSON.stringify(V1))
  assert.ok(old.ok && old.summary.legacy)
  assert.throws(() => migrateV1({}))
})

test('заміна даних зберігає попередні', async () => {
  const b = new MemoryBackend(), repo = new Repo(b, new Keys()); await repo.load()
  repo.update(() => ({ ...busy(), revision: 0 })); await repo.flush()
  await repo.replace(emptyData())
  assert.equal((b.stashed.get('before-replace') as { history: unknown[] }).history.length, 1)
  assert.equal(repo.data.history.length, 0)
})

test('резинки: порядок, архівування з історією', () => {
  let d = calibrate(withBands(), 'band-row', 18, '2026-03-02')
  d = moveBand(d, 'b2', -1)
  assert.deepEqual(d.bands.map((b) => b.id), ['b2', 'b1', 'b3'])
  d = removeBand(removeBand(d, 'b1'), 'b3')
  assert.deepEqual(d.bands.map((b) => [b.id, b.status]), [['b2', 'available'], ['b1', 'archived']])
})

test('нагадування про копію', () => {
  assert.equal(reminders(emptyData(new Date('2026-01-01')), '2026-06-01').backup, false)
  assert.equal(reminders(busy(), '2026-06-01').backup, true)
})

test('порожнє дзеркало не стирає тренування, підсумок якого не встиг записатись', async () => {
  const b = new MemoryBackend(), keys = new Keys()
  const repo = new Repo(b, keys); await repo.load()
  repo.update(() => ({ ...busy(), revision: 0 })); await repo.flush()
  const full = calibrateDay(repo.data, 'lower', '2026-03-04')
  repo.update(() => ({ ...full, active: createWorkout('live', buildPlan(full, 'lower', 'full', '2026-03-05'), 10, 1000) })); await repo.flush()
  keys.setItem(MIRROR_KEY, JSON.stringify({ revision: repo.data.revision + 1, active: null }))
  const next = new Repo(b, keys); await next.load()
  assert.equal(next.data.active?.id, 'live')
})
