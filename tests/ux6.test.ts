/** UX.6: інтеграція фінальних файлів MHR F.4. Файли, контрольні суми, відповідність каталогу, кандидатний режим, кеш. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import type { ExerciseId, Load } from '../src/domain/types.ts'
import { getExercise } from '../src/domain/catalog.ts'
import { MEDIA } from '../src/media/manifest.ts'
import { allVideoUrls, findSpec, pruneMediaCache, resolveMedia, videoUrls, warmMediaCache } from '../src/media/adapter.ts'
import { MEDIA_CACHE_NAME } from '../src/media/cachePolicy.ts'
import { MEDIA_CONFIG } from '../src/media/config.ts'

const load = (variantId: string, setupId: string): Load => ({ variantId, bandId: null, setupId })
const dir = new URL('../public/media/', import.meta.url).pathname
/** Таблиця відповідності з завдання UX.6. */
const TABLE: [string, ExerciseId, string, string][] = [
  ['curl', 'band-curl', 'band', 'under-feet'], ['press_single', 'band-press', 'band', 'under-one-foot-single-arm'],
  ['triceps_oh', 'band-triceps', 'band', 'under-one-foot'], ['squat', 'band-squat', 'bodyweight', 'none'],
  ['rdl', 'band-deadlift', 'band', 'under-feet'], ['pushup', 'pushup', 'standard', 'none'], ['plank', 'plank', 'standard', 'none'],
  ['seated_row', 'band-row', 'band', 'feet-wrap'], ['pull_apart', 'band-pullapart', 'band', 'hands-wide'],
  ['calf_raise', 'band-calf-raise', 'band', 'feet-hands-down'],
]
const files = () => MEDIA.flatMap((m) => [m, ...Object.values(m.sides ?? {})].flatMap((a) => [a.video, a.poster, a.altPoster])).filter((f): f is string => !!f)

test('у production увімкнено всі ролики, крім жиму', () => {
  assert.deepEqual(MEDIA.filter((m) => !m.approved).map((m) => m.sourceId), ['press', 'press_single'])
  assert.equal(MEDIA_CONFIG.candidates, false)
  for (const [src, ex, v, s] of TABLE) assert.equal(findSpec(ex, load(v, s))?.sourceId, src === 'press_single' ? undefined : src, `${ex}/${s}`)
  assert.equal(allVideoUrls('/').length, 8)
})

test('відповідність exerciseId / variantId / setupId таблиці й каталогу', () => {
  for (const [src, ex, v, s] of TABLE) {
    const m = MEDIA.find((x) => x.sourceId === src)!
    assert.equal(m.exerciseId, ex); assert.equal(m.variantId, v); assert.deepEqual(m.setupIds, [s])
    const e = getExercise(ex)
    assert.ok(e.variants.some((x) => x.id === v), src)
    assert.ok(s === 'none' || e.setups.some((x) => x.id === s), `${src}: ${s} є в каталозі`)
    assert.equal(findSpec(ex, load(v, s), MEDIA, true)?.sourceId, src)
  }
})

test('чужого способу демонстрація не підставляється', () => {
  const wrong: [ExerciseId, string, string][] = [['band-row', 'band', 'feet'], ['band-pullapart', 'band', 'hands-shoulder'], ['band-press', 'band', 'under-feet'],
    ['band-triceps', 'band', 'rear-foot'], ['band-squat', 'band', 'feet-shoulders'], ['band-calf-raise', 'bodyweight', 'none'], ['band-calf-raise', 'band', 'feet-shoulders'],
    ['band-deadlift', 'band', 'under-feet-wide'], ['pushup', 'banded', 'upper-back'], ['pushup', 'decline', 'none']]
  for (const [ex, v, s] of wrong) assert.equal(resolveMedia(ex, load(v, s), '/', MEDIA, { legacy3d: false, side: 'left', candidates: true }).kind, 'placeholder', `${ex}/${v}/${s}`)
  for (const [ex, v, s] of wrong) assert.equal(findSpec(ex, load(v, s), MEDIA, true), undefined, `${ex}/${v}/${s} (кандидати)`)
})

test('одноручний жим: окремі ролики лівої й правої; без сторони нічого', () => {
  const l = load('band', 'under-one-foot-single-arm')
  const at = (side?: 'left' | 'right') => resolveMedia('band-press', l, '/', MEDIA.map((m) => ({ ...m, approved: true })), { side, legacy3d: false })
  assert.equal(at().kind, 'placeholder')
  const a = at('left'), b = at('right')
  assert.ok(a.kind === 'video' && b.kind === 'video')
  assert.equal(a.src, '/media/press_single-left-v1.mp4'); assert.equal(b.src, '/media/press_single-right-v1.mp4')
  assert.notEqual(readFileSync(dir + 'press_single-left-v1.mp4').toString('hex'), readFileSync(dir + 'press_single-right-v1.mp4').toString('hex'))
  // двосторонній спосіб жиму ролика не має: стороне-залежний файл йому не підходить
  assert.equal(resolveMedia('band-press', load('band', 'under-one-foot'), '/', MEDIA.map((m) => ({ ...m, approved: true })), { side: 'left', legacy3d: false }).kind, 'placeholder')
})

test('усі 26 файлів на місці, жодного зайвого; 10 MP4 + 11 постерів + 5 фото ззаду; планка — лише зображення', () => {
  const used = new Set(files().map((f) => f.replace('media/', '')))
  assert.equal(used.size, 26)
  assert.equal([...used].filter((f) => f.endsWith('.mp4')).length, 10)
  assert.equal([...used].filter((f) => f.endsWith('.webp')).length, 16)
  assert.deepEqual(readdirSync(dir).sort(), [...used].sort())
  const plank = MEDIA.find((m) => m.sourceId === 'plank')!
  assert.equal(plank.kind, 'static'); assert.equal(plank.video, undefined)
})

test('контрольні суми файлів збігаються з F.4', () => {
  const lines = readFileSync(new URL('../docs/adaptive/ux6-checksums.sha256', import.meta.url), 'utf8').trim().split('\n')
  assert.equal(lines.length, 21)
  for (const line of lines) {
    const [sum, name] = line.split(/\s+/)
    assert.equal(createHash('sha256').update(readFileSync(dir + name)).digest('hex'), sum, name)
  }
})

test('формат: H.264, yuv420p, 60 FPS, без звуку; пропорції маніфесту = розмір кадру', () => {
  const probe = (f: string) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', dir + f], { encoding: 'utf8' })).streams as Record<string, string | number>[]
  for (const m of MEDIA) for (const a of m.sides ? Object.values(m.sides) : [m]) {
    if (!a.video && !a.poster) continue
    const aspect = m.aspect!
    if (a.video) {
      const st = probe(a.video.replace('media/', ''))
      assert.equal(st.length, 1, 'без звуку'); const v = st[0]
      assert.equal(v.codec_name, 'h264'); assert.equal(v.pix_fmt, 'yuv420p'); assert.equal(v.r_frame_rate, '60/1')
      assert.equal((v.width as number) / (v.height as number), aspect, a.video)
    }
    if (a.poster) { const v = probe(a.poster.replace('media/', ''))[0]; assert.equal((v.width as number) / (v.height as number), aspect, a.poster) }
  }
})

test('кандидатний режим: усі 10 вправ мають ролик, жим — на кожну руку', () => {
  assert.equal(allVideoUrls('/', MEDIA, true).length, 10)
  for (const [src, ex, v, s] of TABLE) {
    const l = load(v, s), uni = src === 'press_single'
    for (const side of uni ? (['left', 'right'] as const) : [undefined]) {
      const m = resolveMedia(ex, l, '/', MEDIA, { side, legacy3d: false, candidates: true })
      assert.equal(m.kind, src === 'plank' ? 'image' : 'video', `${src} ${side ?? ''}`)
    }
    assert.equal(videoUrls(ex, l, '/', MEDIA.map((x) => ({ ...x, approved: true }))).length, src === 'plank' ? 0 : uni ? 2 : 1, src)
  }
})

const fakeCaches = (init: string[] = []) => {
  const store = new Map(init.map((u) => [u, 'x']))
  let adds = 0
  const cache = {
    match: async (u: string) => (store.has(u) ? ({} as Response) : undefined),
    add: async (u: string) => { adds++; store.set(u, 'x') },
    keys: async () => [...store.keys()].map((u) => ({ url: `http://h${u}` }) as Request),
    delete: async (r: Request) => store.delete(new URL(r.url).pathname),
  }
  return { caches: { open: async (n: string) => { assert.equal(n, MEDIA_CACHE_NAME); return cache } } as unknown as CacheStorage, store, adds: () => adds }
}

test('офлайн-комплект: один раз, без повторного завантаження; після оновлення зайвого немає', async () => {
  const urls = allVideoUrls('/', MEDIA, true)
  const c = fakeCaches()
  assert.equal((await warmMediaCache(urls, { caches: c.caches, online: true, saveData: false })).length, 10)
  assert.equal((await warmMediaCache(urls, { caches: c.caches, online: true, saveData: false })).length, 0)
  assert.equal(c.adds(), 10)
  // нова версія: стара назва пішла, нова з'явилась
  const next = urls.map((u) => u.replace('-v1.mp4', '-v2.mp4'))
  await warmMediaCache(next, { caches: c.caches, online: true, saveData: false })
  assert.equal((await pruneMediaCache(next, { caches: c.caches })).length, 10)
  assert.deepEqual([...c.store.keys()].sort(), [...next].sort())
  // офлайн і економія трафіку нічого не качають
  assert.deepEqual(await warmMediaCache(urls, { caches: fakeCaches().caches, online: false, saveData: false }), [])
  assert.deepEqual(await warmMediaCache(urls, { caches: fakeCaches().caches, online: true, saveData: true }), [])
})

test('фото ззаду: лише для вправ, де м’язи не видно з ролика; 5:4; контрольні суми', () => {
  const back = MEDIA.filter((m) => m.altPoster)
  assert.deepEqual(back.map((m) => m.sourceId).sort(), ['calf_raise', 'pull_apart', 'rdl', 'seated_row', 'squat'])
  const sums = readFileSync(new URL('../docs/adaptive/ux7-checksums.sha256', import.meta.url), 'utf8').trim().split('\n')
  assert.equal(sums.length, back.length)
  for (const line of sums) {
    const [sum, name] = line.split(/\s+/)
    assert.ok(back.some((m) => m.altPoster === `media/${name}`), name)
    assert.equal(createHash('sha256').update(readFileSync(dir + name)).digest('hex'), sum, name)
    const s = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', dir + name], { encoding: 'utf8' })).streams[0]
    assert.equal(s.width / s.height, 1.25, name)
  }
})
