/** UX.5: підготовка до MHR-відео. Медіаадаптер, сторони, fallback, кешування, офлайн. Фінальних файлів ще немає. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { ExerciseId, Load } from '../src/domain/types.ts'
import { EXERCISES } from '../src/domain/catalog.ts'
import { MEDIA, type MediaSpec } from '../src/media/manifest.ts'
import { MEDIA_CACHE_NAME, isMediaVideo } from '../src/media/cachePolicy.ts'
import { MEDIA_CONFIG } from '../src/media/config.ts'
import { assetFor, fallbackMedia, plannedVideoUrls, resolveMedia, specFor, videoUrls, warmMediaCache, type WarmEnv } from '../src/media/adapter.ts'

const load = (variantId: string, setupId: string): Load => ({ variantId, bandId: null, setupId })
const PRESS = load('band', 'under-one-foot')
const SINGLE = load('band', 'under-one-foot-single-arm') // односторонній
const PUSHUP = load('standard', 'none')

const spec = (over: Partial<MediaSpec>): MediaSpec => ({ sourceId: 't', exerciseId: 'band-press', variantId: 'band', setupIds: ['under-one-foot'], kind: 'loop', approved: true, video: 'media/t-v1.mp4', poster: 'media/t-v1.webp', ...over })
const sidedSpec = (over: Partial<MediaSpec> = {}) => spec({
  setupIds: ['under-one-foot-single-arm'], video: undefined, poster: undefined,
  sides: { left: { video: 'media/p-left.mp4', poster: 'media/p-left.webp' }, right: { video: 'media/p-right.mp4', poster: 'media/p-right.webp' } }, ...over,
})

test('F.3.2-прев\'ю не підключені: шляхів на прев\'ю немає', () => {
  for (const m of MEDIA) {
    assert.equal(m.approved, m.sourceId !== 'press', m.sourceId)
    for (const f of [m.video, m.poster, m.altPoster, ...Object.values(m.sides ?? {}).flatMap((a) => [a.video, a.poster, a.altPoster])]) assert.ok(!f || !/f3\d|f32|preview|30fps/i.test(f), String(f))
  }
  // без способу кріплення ролик мають лише вправи з власною вагою
  const plain = EXERCISES.flatMap((ex) => ex.variants.filter((v) => resolveMedia(ex.id, load(v.id, 'none'), '/').kind === 'video').map((v) => `${ex.id}/${v.id}`))
  assert.deepEqual(plain.sort(), ['band-squat/bodyweight', 'pushup/standard'])
})

test('MP4 і WebP: відео по колу та статична демонстрація, шляхи з base, пропорції', () => {
  assert.deepEqual(resolveMedia('band-press', PRESS, '/sport/', [spec({ altPoster: 'media/t-v1-alt.webp', aspect: 0.8 })]),
    { kind: 'video', src: '/sport/media/t-v1.mp4', poster: '/sport/media/t-v1.webp', altPoster: '/sport/media/t-v1-alt.webp', aspect: 0.8 })
  const plank = spec({ exerciseId: 'plank', variantId: 'standard', setupIds: ['none'], kind: 'static', video: undefined, poster: 'media/plank-v1.webp', aspect: 1.25 })
  assert.deepEqual(resolveMedia('plank', PUSHUP, '/', [plank]), { kind: 'image', src: '/media/plank-v1.webp', altPoster: undefined, aspect: 1.25 })
})

test('сторони: лівий і правий ролики різні; без сторони й без повного набору — нічого', () => {
  const m = [sidedSpec()]
  const at = (side?: 'left' | 'right') => resolveMedia('band-press', SINGLE, '/', m, { side, legacy3d: false })
  assert.equal((at('left') as { src: string }).src, '/media/p-left.mp4')
  assert.equal((at('right') as { src: string }).src, '/media/p-right.mp4')
  assert.equal(at().kind, 'placeholder', 'сторону не вгадуємо')
  const half = sidedSpec({ sides: { left: { video: 'media/p-left.mp4' }, right: {} } })
  assert.equal(resolveMedia('band-press', SINGLE, '/', [half], { side: 'right', legacy3d: false }).kind, 'placeholder')
  assert.equal(specFor('band-press', SINGLE, [half]), undefined, 'без обох рук спеки немає — перемикач не показується')
  assert.ok(specFor('band-press', SINGLE, m))
})

test('односторонній спосіб не отримує спільний ролик, а двосторонній — ролик зі сторонами', () => {
  assert.equal(resolveMedia('band-press', SINGLE, '/', [spec({ setupIds: ['under-one-foot-single-arm'] })], { side: 'left', legacy3d: false }).kind, 'placeholder')
  assert.equal(resolveMedia('band-press', PRESS, '/', [sidedSpec({ setupIds: ['under-one-foot'] })], { side: 'left', legacy3d: false }).kind, 'placeholder')
  assert.equal(assetFor(spec({}), false)?.video, 'media/t-v1.mp4')
})

test('не підставляє відео іншого способу, варіанта чи вправи; незатверджене й порожнє ігнорується', () => {
  const m = [spec({})]
  for (const l of [load('band', 'under-feet'), load('bodyweight', 'none'), load('band', 'under-one-foot-single-arm')]) assert.equal(resolveMedia('band-press', l, '/', m, { legacy3d: false }).kind, 'placeholder')
  assert.equal(resolveMedia('band-curl', load('band', 'under-feet'), '/', m, { legacy3d: false }).kind, 'placeholder')
  assert.equal(resolveMedia('band-press', PRESS, '/', [spec({ approved: false })], { legacy3d: false }).kind, 'placeholder')
  assert.equal(resolveMedia('band-press', PRESS, '/', [spec({ setupIds: [] })], { legacy3d: false }).kind, 'placeholder')
  assert.equal(resolveMedia('band-press', PRESS, '/', [spec({ video: undefined })], { legacy3d: false }).kind, 'placeholder')
})

test('fallback: затверджене → стара 3D лише за конфігурацією → текст; запасний шлях після помилки файла', () => {
  const press = load('band', 'under-feet')
  assert.deepEqual(resolveMedia('band-press', press, '/', [], { legacy3d: true }), { kind: 'model3d', id: 'band-press' })
  assert.deepEqual(resolveMedia('band-press', press, '/', [], { legacy3d: false }), { kind: 'placeholder' })
  assert.deepEqual(fallbackMedia('band-press', press, false), { kind: 'placeholder' })
  assert.deepEqual(fallbackMedia('band-press', press, true), { kind: 'model3d', id: 'band-press' })
  // затверджений ролик має пріоритет над старою 3D для того самого способу
  const own = spec({ setupIds: ['under-feet'] })
  assert.equal(resolveMedia('band-press', press, '/', [own], { legacy3d: true }).kind, 'video')
  assert.equal(MEDIA_CONFIG.legacy3d, true, 'до F.4 стара 3D лишається ввімкненою за замовчуванням')
})

test('кешування: ролики лише потрібних навантажень, обидві руки, без дублів і без незатверджених', () => {
  const m = [spec({ setupIds: ['under-one-foot'] }), sidedSpec(), spec({ exerciseId: 'band-curl', setupIds: ['under-feet'], video: 'media/c.mp4' }), spec({ exerciseId: 'plank', variantId: 'standard', setupIds: ['none'], kind: 'static', video: undefined, poster: 'media/pl.webp' })]
  assert.deepEqual(videoUrls('band-press', SINGLE, '/b/', m), ['/b/media/p-left.mp4', '/b/media/p-right.mp4'])
  assert.deepEqual(videoUrls('plank', load('standard', 'none'), '/', m), [], 'WebP кешується precache-ом, не цим')
  const used = [{ id: 'band-press' as ExerciseId, load: PRESS }, { id: 'band-press' as ExerciseId, load: PRESS }, { id: 'band-press' as ExerciseId, load: SINGLE }]
  assert.deepEqual(plannedVideoUrls(used, '/', m), ['media/t-v1.mp4', 'media/p-left.mp4', 'media/p-right.mp4'].map((p) => `/${p}`))
  assert.deepEqual(plannedVideoUrls([{ id: 'band-press', load: PRESS }], '/', MEDIA), [], 'двосторонній жим без ролика — нічого не качаємо')
})

const fakeCaches = (pre: string[] = [], failing: string[] = []) => {
  const store = new Set(pre), opened: string[] = []
  const caches = { open: async (name: string) => { opened.push(name); return { match: async (u: string) => (store.has(u) ? {} : undefined), add: async (u: string) => { if (failing.includes(u)) throw new Error('offline'); store.add(u) } } as unknown as Cache } }
  return { caches: caches as WarmEnv['caches'], store, opened }
}

test('прогрів кешу: по одному, пропускає вже кешовані, не падає на помилці, окремий кеш', async () => {
  const f = fakeCaches(['/a.mp4'], ['/c.mp4'])
  const added = await warmMediaCache(['/a.mp4', '/b.mp4', '/c.mp4'], { caches: f.caches, online: true, saveData: false })
  assert.deepEqual(added, ['/b.mp4'])
  assert.ok(f.store.has('/b.mp4') && !f.store.has('/c.mp4'))
  assert.deepEqual(f.opened, [MEDIA_CACHE_NAME])
})

test('офлайн і економія трафіку: нічого не качаємо; без Cache API — нічого', async () => {
  const f = fakeCaches()
  assert.deepEqual(await warmMediaCache(['/a.mp4'], { caches: f.caches, online: false, saveData: false }), [])
  assert.deepEqual(await warmMediaCache(['/a.mp4'], { caches: f.caches, online: true, saveData: true }), [])
  assert.deepEqual(await warmMediaCache(['/a.mp4'], { caches: undefined, online: true, saveData: false }), [])
  assert.deepEqual(await warmMediaCache([], { caches: f.caches, online: true, saveData: false }), [])
  assert.equal(f.opened.length, 0)
})

test('service worker: MP4 з media/ під будь-яким base — окремий кеш із підтримкою Range; WebP — у precache', () => {
  assert.ok(isMediaVideo('/media/pushup-v1.mp4') && isMediaVideo('/sport/media/press-left-v1.mp4'))
  assert.ok(!isMediaVideo('/media/pushup-v1.webp') && !isMediaVideo('/assets/x.mp4') && !isMediaVideo('/media/a/b.mp4'))
  assert.ok(isMediaVideo('https://x.test/sport/media/p.mp4?v=2'))
  const cfg = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8')
  assert.match(cfg, /rangeRequests: true/)
  assert.match(cfg, /urlPattern: MEDIA_VIDEO_RE/) // RegExp, а не функція: у sw.js імпортів немає
  assert.match(cfg, /cacheName: MEDIA_CACHE_NAME/)
  assert.match(cfg, /globPatterns: \[[^\]]*webp/)
})
