/** Спільна база: справжній server/sport_server.py і кілька «пристроїв» із власним сховищем. */
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync, writeFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MemoryBackend } from '../src/storage/backend.ts'
import { Repo } from '../src/storage/repo.ts'
import { Syncer } from '../src/sync/sync.ts'
import { merge, same, shared } from '../src/sync/merge.ts'
import { startWorkoutFixture } from './sync-helpers.ts'
import { calibrate } from './fixtures.ts'

const PORT = 3990 + (process.pid % 900), URL_ = `http://127.0.0.1:${PORT}/`
const dir = mkdtempSync(join(tmpdir(), 'sport-sync-')), dist = join(dir, 'dist'), db = join(dir, 'data')
let srv: ChildProcess
const start = async () => {
  srv = spawn('python3', [new URL('../server/sport_server.py', import.meta.url).pathname, '--dist', dist, '--data', db, '--port', String(PORT)], { stdio: ['ignore', 'ignore', 'inherit'] })
  for (let i = 0; i < 100; i++) { try { await fetch(URL_ + 'api/state'); return } catch { await new Promise((r) => setTimeout(r, 50)) } }
  throw new Error('сервер не стартував')
}
const stop = () => new Promise<void>((r) => { srv.once('exit', () => r()); srv.kill() })
before(async () => { cpSync(new URL('../public/media', import.meta.url).pathname, join(dist, 'media'), { recursive: true }); writeFileSync(join(dist, 'index.html'), '<!doctype html>'); await start() })
after(async () => { await stop(); rmSync(dir, { recursive: true }) })

const device = async (http?: typeof fetch) => {
  const m = new Map<string, string>()
  const repo = new Repo(new MemoryBackend(), { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v) }, removeItem: (k) => { m.delete(k) } })
  await repo.load()
  return { repo, sync: new Syncer(repo, URL_, http) }
}
const D = '2026-12-31'
const max = (r: Repo, id: string) => r.data.calibrations.filter((c) => c.exerciseId === id).map((c) => c.value)

test('максимум з телефону з’являється на ноуті; новий пристрій нічого не затирає', async () => {
  const phone = await device(), laptop = await device()
  phone.repo.update((d) => calibrate(d, 'pushup', 25, D)); await phone.sync.now()
  assert.equal(phone.sync.state.status, 'saved'); assert.equal(phone.sync.state.pending, false)
  await laptop.sync.now()
  assert.deepEqual(max(laptop.repo, 'pushup'), [25])
  assert.ok(same(shared(laptop.repo.data), shared(phone.repo.data)))
  const rev = async () => ((await (await fetch(URL_ + 'api/state')).json()) as { rev: number }).rev
  const before_ = await rev(); await laptop.sync.now(); await phone.sync.now()
  assert.equal(await rev(), before_, 'без змін нічого не записується')
})

test('зміни на двох пристроях одночасно об’єднуються', async () => {
  const a = await device(), b = await device(); await a.sync.now(); await b.sync.now()
  a.repo.update((d) => calibrate(d, 'band-curl', 15, D))
  b.repo.update((d) => ({ ...calibrate(d, 'plank', 50, D), settings: { ...d.settings, trainingDays: [1, 3, 5] } }))
  await Promise.all([a.sync.now(), b.sync.now()]); await a.sync.now(); await b.sync.now()
  for (const r of [a.repo, b.repo]) {
    assert.deepEqual([max(r, 'pushup'), max(r, 'band-curl'), max(r, 'plank')], [[25], [15], [50]])
    assert.deepEqual(r.data.settings.trainingDays, [1, 3, 5])
  }
})

test('без зв’язку: зміни чекають і відправляються після появи сервера; база переживає перезапуск', async () => {
  const a = await device(); await a.sync.now(); await stop()
  a.repo.update((d) => calibrate(d, 'band-squat', 17, D)); await a.sync.now()
  assert.equal(a.sync.state.status, 'offline'); assert.equal(a.sync.state.pending, true)
  await start(); await a.sync.now()
  assert.equal(a.sync.state.status, 'saved')
  const b = await device(); await b.sync.now()
  assert.deepEqual([max(b.repo, 'pushup'), max(b.repo, 'band-squat')], [[25], [17]])
})

test('зміна під час обміну не губиться', async () => {
  let once = true
  const a = await device(async (u, i) => { const r = await fetch(u, i); if (once && i?.method === 'PUT') { once = false; a.repo.update((d) => calibrate(d, 'band-row', 16, D)) } return r })
  a.repo.update((d) => calibrate(d, 'band-triceps', 14, D)); await a.sync.now()
  const b = await device(); await b.sync.now()
  assert.deepEqual([max(b.repo, 'band-triceps'), max(b.repo, 'band-row')], [[14], [16]])
})

test('видалене зникає всюди; незавершене тренування лишається на своєму пристрої', async () => {
  const a = await device(), b = await device(); await a.sync.now(); await b.sync.now()
  a.repo.update((d) => startWorkoutFixture(d, D)); const active = a.repo.data.active!.id
  b.repo.update((d) => ({ ...d, bands: d.bands.filter((x) => x.id !== 'pb-45-green') })); await b.sync.now(); await a.sync.now(); await b.sync.now()
  assert.equal(a.repo.data.bands.some((x) => x.id === 'pb-45-green'), false)
  assert.equal(a.repo.data.active?.id, active); assert.equal(b.repo.data.active, null)
})

test('фото передаються між пристроями', async () => {
  const a = await device(), b = await device(); await a.sync.now()
  const bytes = new Uint8Array([1, 2, 3, 4])
  await a.repo.backend.putBlob('ph1', new Blob([bytes], { type: 'image/jpeg' }))
  a.repo.update((d) => ({ ...d, photos: [...d.photos, { id: 'ph1', date: D, view: 'front' }] })); await a.sync.now(); await b.sync.now()
  assert.deepEqual(new Uint8Array(await (await b.repo.backend.getBlob('ph1'))!.arrayBuffer()), bytes)
})

test('базу відновлено зі старої копії: пристрій повертає в неї новіші записи, а не видаляє їх', async () => {
  const a = await device(); await a.sync.now()
  const n = a.repo.data.calibrations.length; assert.ok(n >= 5)
  await stop(); for (const f of readdirSync(db)) if (f.startsWith('sport.db')) rmSync(join(db, f))
  const backup = readdirSync(join(db, 'backups'))[0]; cpSync(join(db, 'backups', backup), join(db, 'sport.db')); await start()
  a.repo.update((d) => ({ ...d, settings: { ...d.settings, volume: 0.5 } })); await a.sync.now()
  assert.equal(a.repo.data.calibrations.length, n)
  const b = await device(); await b.sync.now(); assert.equal(b.repo.data.calibrations.length, n)
})

test('новіша версія даних не чіпається; порожня відповідь проксі — «немає зв’язку»', async () => {
  const a = await device(async () => Response.json({ rev: 99, data: { schemaVersion: 6 } })); await a.sync.now(); assert.equal(a.sync.state.status, 'newer')
  const b = await device(async () => new Response('', { status: 502 })); await b.sync.now(); assert.equal(b.sync.state.status, 'offline')
})

test('конфлікт тієї самої вправи: лишаються обидва тести, стан — свіжіший', async () => {
  const base = shared((await device()).repo.data), l = calibrate(base, 'pushup', 20, '2026-12-01'), s = calibrate(base, 'pushup', 28, '2026-12-20')
  const m = merge(base, l, s)
  assert.deepEqual(m.calibrations.map((c) => c.value), [20, 28]); assert.equal(m.exercises.pushup!.lastCalibrationDate, '2026-12-20')
})

test('сервер: чужі запити, вихід за теку, часткове відео', async () => {
  const put = (h: Record<string, string>, body: string) => fetch(URL_ + 'api/state', { method: 'PUT', headers: h, body }).then((r) => r.status)
  assert.equal(await put({}, '{}'), 403); assert.equal(await put({ 'X-Sport': '1' }, '{}'), 400); assert.equal(await put({ 'X-Sport': '1' }, '{"base":0,"data":{"schemaVersion":5,"history":[]}}'), 409)
  assert.equal((await fetch(URL_ + '..%2Fdata%2Fsport.db')).status, 404); assert.equal((await fetch(URL_ + '%2Fetc%2Fpasswd')).status, 404)
  const r = await fetch(URL_ + 'media/pushup-v1.mp4', { headers: { Range: 'bytes=0-1' } })
  assert.equal(r.status, 206); assert.match(r.headers.get('content-range')!, /^bytes 0-1\/\d+$/); assert.equal((await r.arrayBuffer()).byteLength, 2)
})
