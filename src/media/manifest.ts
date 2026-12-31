/**
 * Єдиний перелік демонстрацій MHR F.4 (файли в public/media/, контрольні суми — docs/adaptive/ux6-report.md).
 * `approved: true` — увімкнено власником 2026-12-31 (техніку тренер не перевіряв). Жим (`false`) — лише в тестовій збірці
 * `VITE_MHR_TEST=1`. Щоб затвердити: узгодити з користувачем і змінити `approved` на true.
 */
import type { ExerciseId } from '../domain/types.ts'

/** Файли однієї демонстрації. Шляхи — відносно кореня застосунку (`media/…`). Формати: MP4 (H.264) і WebP. */
export interface MediaAsset {
  /** MP4 по колу, без звуку. */
  video?: string
  /** WebP: перший кадр ролика або сама статична демонстрація. */
  poster?: string
  /** Фото ззаду (WebP, 5:4) для вправ, де робочі м'язи не видно з ракурсу ролика. Показується під роликом. */
  altPoster?: string
}

export interface MediaSpec extends MediaAsset {
  /** Ідентифікатор специфікації в конвеєрі анімацій. */
  sourceId: string
  exerciseId: ExerciseId
  variantId: string
  /** Способи кріплення, яким ролик відповідає. Порожньо — відповідність ще не підтверджена, не показуємо. */
  setupIds: string[]
  /** loop — MP4 по колу; static — нерухома демонстрація (планка). */
  kind: 'loop' | 'static'
  approved: boolean
  /**
   * Окремі файли для лівої й правої руки. Обов'язкові для одностороннього способу (і лише для нього):
   * один спільний ролик там не підходить, бо показав би одну руку на обидві сторони.
   */
  sides?: { left: MediaAsset; right: MediaAsset }
  /** Ширина / висота кадру (0.8 — вертикальний 4:5, 1.25 — горизонтальний 5:4). Резервує місце, щоб сторінка не стрибала. */
  aspect?: number
  note?: string
}

export const MEDIA: MediaSpec[] = [
  { sourceId: 'curl', exerciseId: 'band-curl', variantId: 'band', setupIds: ['under-feet'], kind: 'loop', approved: true, aspect: 0.8, video: 'media/curl-v1.mp4', poster: 'media/curl-v1.webp', },
  { sourceId: 'press', exerciseId: 'band-press', variantId: 'band', setupIds: ['under-one-foot'], kind: 'loop', approved: false,
    note: 'ролика немає: F.4 не рендерив двосторонній жим; «під обома стопами» не покрито', },
  { sourceId: 'press_single', exerciseId: 'band-press', variantId: 'band', setupIds: ['under-one-foot-single-arm'], kind: 'loop', approved: false, aspect: 0.8,
    sides: { left: { video: 'media/press_single-left-v1.mp4', poster: 'media/press_single-left-v1.webp' }, right: { video: 'media/press_single-right-v1.mp4', poster: 'media/press_single-right-v1.webp' } },
    note: 'одна рука, окремі ролики для лівої й правої; техніка частково перевірена, спосіб прихований у звичайній збірці', },
  { sourceId: 'triceps_oh', exerciseId: 'band-triceps', variantId: 'band', setupIds: ['under-one-foot'], kind: 'loop', approved: true, aspect: 0.8, video: 'media/triceps_oh-v1.mp4', poster: 'media/triceps_oh-v1.webp', },
  { sourceId: 'squat', exerciseId: 'band-squat', variantId: 'bodyweight', setupIds: ['none'], kind: 'loop', approved: true, aspect: 0.8, video: 'media/squat-v1.mp4', poster: 'media/squat-v1.webp', altPoster: 'media/squat-back-v1.webp',
    note: 'без резинки; присідання з резинкою не покрито', },
  { sourceId: 'rdl', exerciseId: 'band-deadlift', variantId: 'band', setupIds: ['under-feet'], kind: 'loop', approved: true, aspect: 0.8, video: 'media/rdl-v1.mp4', poster: 'media/rdl-v1.webp', altPoster: 'media/rdl-back-v1.webp', },
  { sourceId: 'pushup', exerciseId: 'pushup', variantId: 'standard', setupIds: ['none'], kind: 'loop', approved: true, aspect: 1.25, video: 'media/pushup-v1.mp4', poster: 'media/pushup-v1.webp', },
  { sourceId: 'plank', exerciseId: 'plank', variantId: 'standard', setupIds: ['none'], kind: 'static', approved: true, aspect: 1.25, poster: 'media/plank-v1.webp', },
  { sourceId: 'seated_row', exerciseId: 'band-row', variantId: 'band', setupIds: ['feet-wrap'], kind: 'loop', approved: true, aspect: 1.25, video: 'media/seated_row-v1.mp4', poster: 'media/seated_row-v1.webp', altPoster: 'media/seated_row-back-v1.webp',
    note: 'setupId запропонований, не підтверджений: у рендері петля обмотана навколо стоп один раз (band.wraps=1), що відповідає feet-wrap; звичайна петля за стопами (feet) не покрита', },
  { sourceId: 'pull_apart', exerciseId: 'band-pullapart', variantId: 'band', setupIds: ['hands-wide'], kind: 'loop', approved: true, aspect: 0.8, video: 'media/pull_apart-v1.mp4', poster: 'media/pull_apart-v1.webp', altPoster: 'media/pull_apart-back-v1.webp',
    note: 'setupId запропонований, не підтверджений: у конфігурації «трохи ширше плечей»; обидві гілки петлі в кожному кулаці', },
  { sourceId: 'calf_raise', exerciseId: 'band-calf-raise', variantId: 'band', setupIds: ['feet-hands-down'], kind: 'loop', approved: true, aspect: 0.8, video: 'media/calf_raise-v1.mp4', poster: 'media/calf_raise-v1.webp', altPoster: 'media/calf_raise-back-v1.webp',
    note: 'з резинкою, кінці в опущених руках; варіанти без резинки не покрито', },
]
