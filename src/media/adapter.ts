/**
 * Єдина точка, де вирішується, чим показувати вправу. Демонстрація має відповідати
 * і варіанту, і способу кріплення — інакше краще нічого, ніж неправильний рух.
 */
import type { Exercise, ExerciseId, Load, Side } from '../domain/types.ts'
import { MEDIA, type MediaAsset, type MediaSpec } from './manifest.ts'
import { MEDIA_CACHE_NAME } from './cachePolicy.ts'
import { MEDIA_CONFIG } from './config.ts'
import { isUnilateral } from '../domain/sides.ts'
import { allowedSetups, allowedVariants, isLoadAllowed } from '../domain/availability.ts'

export type Media =
  | { kind: 'video'; src: string; poster?: string; altPoster?: string; aspect?: number }
  | { kind: 'image'; src: string; altPoster?: string; aspect?: number }
  | { kind: 'model3d'; id: string }
  | { kind: 'placeholder' }

/** Тимчасові 3D-демонстрації попередньої версії: ключ — вправа|варіант|спосіб, якому вони відповідають. */
export const MODEL_3D: Record<string, string> = {
  'pushup|standard|none': 'pushup',
  'pushup|banded|upper-back': 'band-pushup',
  'band-row|band|feet': 'band-row',
  'band-press|band|under-feet': 'band-press',
  'band-pullapart|band|hands-wide': 'band-pullapart',
  'band-curl|band|under-feet': 'band-curl',
  'band-squat|band|feet-shoulders': 'band-squat',
  'band-deadlift|band|under-feet': 'band-deadlift',
  'plank|standard|none': 'plank',
}

export const mediaKey = (id: ExerciseId, load: Pick<Load, 'variantId' | 'setupId'>) => `${id}|${load.variantId}|${load.setupId}`

export function findSpec(id: ExerciseId, load: Load, manifest: MediaSpec[] = MEDIA, candidates: boolean = MEDIA_CONFIG.candidates) {
  return manifest.find((m) => (m.approved || candidates) && m.exerciseId === id && m.variantId === load.variantId && m.setupIds.includes(load.setupId))
}

/** Що показати, якщо затвердженого файлу немає чи він не відкрився. Стара 3D — лише коли ввімкнена конфігурацією. */
export function fallbackMedia(id: ExerciseId, load: Load, legacy3d: boolean = MEDIA_CONFIG.legacy3d): Media {
  const model = legacy3d ? MODEL_3D[mediaKey(id, load)] : undefined
  return model ? { kind: 'model3d', id: model } : { kind: 'placeholder' }
}

/**
 * Файли, що відповідають саме цьому навантаженню й (для одностороннього способу) цій стороні.
 * Односторонній спосіб без окремих файлів на кожну руку — не підходить, і навпаки: спільний ролик
 * двостороннього способу не має сторін. Неповний набір файлів = немає демонстрації.
 */
export function assetFor(spec: MediaSpec, uni: boolean, side?: Side): MediaAsset | null {
  const ok = (a?: MediaAsset) => (a && (spec.kind === 'loop' ? a.video : a.poster) ? a : null)
  if (uni) return spec.sides && side ? ok(spec.sides[side]) : null
  return spec.sides ? null : ok(spec)
}

/** Затверджена специфікація для навантаження (незалежно від сторони). */
export const specFor = (id: ExerciseId, load: Load, manifest: MediaSpec[] = MEDIA, candidates?: boolean) => {
  const spec = findSpec(id, load, manifest, candidates)
  return spec && (assetFor(spec, isUnilateral(id, load), 'left') && (!isUnilateral(id, load) || assetFor(spec, true, 'right'))) ? spec : undefined
}

export function resolveMedia(id: ExerciseId, load: Load, base = '/', manifest: MediaSpec[] = MEDIA, opts: { side?: Side; legacy3d?: boolean; candidates?: boolean } = {}): Media {
  const spec = findSpec(id, load, manifest, opts.candidates)
  const url = (p?: string) => (p ? `${base}${p}` : undefined)
  const asset = spec ? assetFor(spec, isUnilateral(id, load), opts.side) : null
  const aspect = spec?.aspect ? { aspect: spec.aspect } : {}
  if (spec && asset) {
    if (spec.kind === 'loop') return { kind: 'video', src: url(asset.video)!, poster: url(asset.poster), altPoster: url(asset.altPoster), ...aspect }
    return { kind: 'image', src: url(asset.poster)!, altPoster: url(asset.altPoster), ...aspect }
  }
  return fallbackMedia(id, load, opts.legacy3d)
}

/** MP4, потрібні для цього навантаження (обидві руки для одностороннього способу). Лише затверджені й повні. */
export function videoUrls(id: ExerciseId, load: Load, base = '/', manifest: MediaSpec[] = MEDIA): string[] {
  const spec = specFor(id, load, manifest)
  if (!spec || spec.kind !== 'loop') return []
  const uni = isUnilateral(id, load)
  const files = uni ? [assetFor(spec, true, 'left'), assetFor(spec, true, 'right')] : [assetFor(spec, false)]
  return files.flatMap((a) => (a?.video ? [`${base}${a.video}`] : []))
}

/** Усі ролики, які можна показати (затверджені; у тестовій збірці й кандидати). Для одноразового завантаження комплекту. */
export const allVideoUrls = (base = '/', manifest: MediaSpec[] = MEDIA, candidates: boolean = MEDIA_CONFIG.candidates): string[] =>
  manifest.filter((m) => (m.approved || candidates) && m.kind === 'loop' && m.setupIds.length)
    .flatMap((m) => (m.sides ? [m.sides.left, m.sides.right] : [m]).flatMap((a) => (a.video ? [`${base}${a.video}`] : [])))

/** Навантаження для показу, коли вправу ще не відкалібровано. */
export const demoLoad = (ex: Exercise): Load => {
  // показуємо спосіб, для якого є ролик, а не перший у списку
  for (const m of MEDIA) {
    if (m.exerciseId !== ex.id) continue
    const load: Load = { variantId: m.variantId, bandId: null, setupId: m.setupIds[0] ?? '' }
    if (m.setupIds.length && isLoadAllowed(ex, load) && specFor(ex.id, load)) return load
  }
  const allowed = allowedVariants(ex)
  const v = allowed.find((x) => x.id === ex.defaultVariant) ?? allowed[0] ?? ex.variants[0]
  return { variantId: v.id, bandId: null, setupId: v.usesBand ? allowedSetups(ex, v)[0]?.id ?? 'none' : 'none' }
}

/** Унікальні ролики для навантажень, які людина реально використовує (не весь каталог). */
export const plannedVideoUrls = (items: { id: ExerciseId; load: Load }[], base = '/', manifest: MediaSpec[] = MEDIA) =>
  [...new Set(items.flatMap((i) => videoUrls(i.id, i.load, base, manifest)))]

export interface WarmEnv { caches?: Pick<CacheStorage, 'open'>; online: boolean; saveData: boolean }
const defaultEnv = (): WarmEnv => ({
  caches: 'caches' in globalThis ? globalThis.caches : undefined,
  online: typeof navigator === 'undefined' || navigator.onLine !== false,
  saveData: !!(globalThis.navigator as { connection?: { saveData?: boolean } } | undefined)?.connection?.saveData,
})

/**
 * Ролики кешуються окремо й повністю (відповідь 200): iOS запитує відео частинами, а звичайний precache
 * таких запитів не обслуговує. Качаємо по одному, лише передані (потрібні) адреси, не в режимі економії
 * трафіку й не офлайн. Повертає, що саме додано.
 */
export async function warmMediaCache(urls: string[], env: WarmEnv = defaultEnv()): Promise<string[]> {
  if (!urls.length || !env.caches || !env.online || env.saveData) return []
  const cache = await env.caches.open(MEDIA_CACHE_NAME)
  const added: string[] = []
  for (const u of urls) {
    if (await cache.match(u)) continue
    try { await cache.add(u); added.push(u) } catch { /* без мережі чи 404 — наступного разу */ }
  }
  return added
}

/**
 * Після оновлення версії медіа прибрати з кешу ролики, яких уже немає в маніфесті (нова версія файлу = нова назва).
 * Порівнюємо за шляхом, без origin і параметрів. Повертає видалені адреси.
 */
export async function pruneMediaCache(keepUrls: string[], env: Pick<WarmEnv, 'caches'> = defaultEnv()): Promise<string[]> {
  if (!env.caches) return []
  const cache = await env.caches.open(MEDIA_CACHE_NAME)
  const keep = new Set(keepUrls.map((u) => new URL(u, 'http://x').pathname))
  const removed: string[] = []
  for (const req of await cache.keys()) {
    if (keep.has(new URL(req.url).pathname)) continue
    if (await cache.delete(req)) removed.push(req.url)
  }
  return removed
}

/**
 * Для вправи без власного навантаження початкове — спосіб, для якого є ролик (резинка — та, що
 * запропонована). Так калібрування одразу показує демонстрацію без демо-профілю. Без придатного ролика — `base` без змін.
 */
export function withDemoMedia(ex: Exercise, base: Load | null, anyBandId: string | null = null, candidates: boolean = MEDIA_CONFIG.candidates, manifest: MediaSpec[] = MEDIA): Load | null {
  for (const m of manifest) {
    if (m.exerciseId !== ex.id || !m.setupIds.length) continue
    const demo: Load = { variantId: m.variantId, bandId: null, setupId: m.setupIds[0] }
    if (!isLoadAllowed(ex, demo) || !specFor(ex.id, demo, manifest, candidates)) continue
    return ex.variants.find((x) => x.id === demo.variantId)?.usesBand ? ((base?.bandId ?? anyBandId) ? { ...demo, bandId: base?.bandId ?? anyBandId } : base) : demo
  }
  return base
}
