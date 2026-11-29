/**
 * Єдина точка, де вирішується, чим показувати вправу. Демонстрація має відповідати
 * і варіанту, і способу кріплення — інакше краще нічого, ніж неправильний рух.
 */
import type { Exercise, ExerciseId, Load } from '../domain/types.ts'
import { MEDIA, type MediaSpec } from './manifest.ts'
import { allowedSetups, allowedVariants } from '../domain/availability.ts'

export type Media =
  | { kind: 'video'; src: string; poster?: string; altPoster?: string }
  | { kind: 'image'; src: string; altPoster?: string }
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

export function findSpec(id: ExerciseId, load: Load, manifest: MediaSpec[] = MEDIA) {
  return manifest.find((m) => m.approved && m.exerciseId === id && m.variantId === load.variantId && m.setupIds.includes(load.setupId))
}

/** Що показати, якщо фінального файлу немає чи він не відкрився. */
export function fallbackMedia(id: ExerciseId, load: Load): Media {
  const model = MODEL_3D[mediaKey(id, load)]
  return model ? { kind: 'model3d', id: model } : { kind: 'placeholder' }
}

export function resolveMedia(id: ExerciseId, load: Load, base = '/', manifest: MediaSpec[] = MEDIA): Media {
  const spec = findSpec(id, load, manifest)
  const url = (p?: string) => (p ? `${base}${p}` : undefined)
  if (spec?.kind === 'loop' && spec.video) return { kind: 'video', src: url(spec.video)!, poster: url(spec.poster), altPoster: url(spec.altPoster) }
  if (spec?.kind === 'static' && spec.poster) return { kind: 'image', src: url(spec.poster)!, altPoster: url(spec.altPoster) }
  return fallbackMedia(id, load)
}

/** Навантаження для показу, коли вправу ще не відкалібровано. */
export const demoLoad = (ex: Exercise): Load => {
  const allowed = allowedVariants(ex)
  const v = allowed.find((x) => x.id === ex.defaultVariant) ?? allowed[0] ?? ex.variants[0]
  return { variantId: v.id, bandId: null, setupId: v.usesBand ? allowedSetups(ex, v)[0]?.id ?? 'none' : 'none' }
}

/**
 * Ролики кешуються окремо й повністю: iOS запитує відео частинами, а precache таких запитів не обслуговує.
 * Поки затверджених файлів немає — нічого не робить.
 */
export async function warmMediaCache(base = '/', manifest: MediaSpec[] = MEDIA) {
  const urls = manifest.filter((m) => m.approved && m.video).map((m) => `${base}${m.video}`)
  if (!urls.length || !('caches' in globalThis)) return
  const cache = await caches.open('sport-media')
  await Promise.all(urls.map(async (u) => { if (!(await cache.match(u))) await cache.add(u).catch(() => {}) }))
}
