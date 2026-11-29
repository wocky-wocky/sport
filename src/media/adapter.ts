/**
 * Єдина точка, де вирішується, чим показувати вправу. Фінальні MP4 додаються лише тут:
 * покласти файл у public/media/ і вписати в VIDEOS. Логіка тренувань від цього не залежить.
 */
export type Media =
  | { kind: 'video'; src: string; poster?: string }
  | { kind: 'model3d'; id: string }
  | { kind: 'placeholder' }

/** mediaId (або `mediaId:variantId`) → файл у public/media. Поки порожньо: фінальні анімації не затверджені. */
export const VIDEOS: Record<string, { src: string; poster?: string }> = {}

/** Наявні тимчасові 3D-демонстрації з попередньої версії. */
const MODEL_3D: Record<string, string> = {
  'pushup': 'pushup', 'pushup:banded': 'band-pushup', 'band-row': 'band-row', 'band-press': 'band-press',
  'band-pullapart': 'band-pullapart', 'band-curl': 'band-curl', 'band-squat': 'band-squat', 'band-deadlift': 'band-deadlift', 'plank': 'plank',
}
/** Варіанти, для яких загальна демонстрація показала б інший рух. */
const NO_FALLBACK = new Set(['pushup:incline', 'pushup:knees', 'pushup:decline', 'plank:knees', 'band-squat:bodyweight', 'band-calf-raise:single'])

export function resolveMedia(mediaId: string, variantId?: string, base = '/'): Media {
  const specific = variantId ? `${mediaId}:${variantId}` : mediaId
  const video = VIDEOS[specific] ?? (NO_FALLBACK.has(specific) ? undefined : VIDEOS[mediaId])
  if (video) return { kind: 'video', src: `${base}${video.src}`, poster: video.poster && `${base}${video.poster}` }
  const id = MODEL_3D[specific] ?? (NO_FALLBACK.has(specific) ? undefined : MODEL_3D[mediaId])
  return id ? { kind: 'model3d', id } : { kind: 'placeholder' }
}
