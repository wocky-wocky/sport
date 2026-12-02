/**
 * Єдиний перелік запланованих фінальних демонстрацій. Звірено зі специфікаціями F.2.9
 * (animation-pipeline/pilot/f29/config/exercises). Жодна не затверджена: `approved: false`, файлів немає.
 * Щоб підключити: покласти файли в public/media/, вписати шляхи, перевірити setupIds і поставити approved.
 */
import type { ExerciseId } from '../domain/types.ts'

/** Файли однієї демонстрації. Шляхи — відносно кореня застосунку (`media/…`). Формати: MP4 (H.264) і WebP. */
export interface MediaAsset {
  /** MP4 по колу, без звуку. */
  video?: string
  /** WebP: перший кадр ролика або сама статична демонстрація. */
  poster?: string
  /** Додатковий статичний ракурс (WebP). */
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
  { sourceId: 'pushup', exerciseId: 'pushup', variantId: 'standard', setupIds: ['none'], kind: 'loop', approved: false },
  { sourceId: 'seated_row', exerciseId: 'band-row', variantId: 'band', setupIds: [], kind: 'loop', approved: false,
    note: 'band: around_feet, wraps 1 — підтвердити, чи це «за стопами» чи «з обмоткою»' },
  { sourceId: 'press', exerciseId: 'band-press', variantId: 'band', setupIds: ['under-one-foot'], kind: 'loop', approved: false,
    note: 'під лівою стопою, стрічка за головою; «під обома стопами» не покрито' },
  { sourceId: 'pull_apart', exerciseId: 'band-pullapart', variantId: 'band', setupIds: [], kind: 'loop', approved: false,
    note: 'ширину хвату не задано — підтвердити: ширше плечей чи на ширині плечей' },
  { sourceId: 'curl', exerciseId: 'band-curl', variantId: 'band', setupIds: ['under-feet'], kind: 'loop', approved: false },
  { sourceId: 'triceps_oh', exerciseId: 'band-triceps', variantId: 'band', setupIds: ['under-one-foot'], kind: 'loop', approved: false,
    note: 'під лівою стопою, стопи поруч' },
  { sourceId: 'squat', exerciseId: 'band-squat', variantId: 'bodyweight', setupIds: ['none'], kind: 'loop', approved: false,
    note: 'без резинки; присідання з резинкою не покрито' },
  { sourceId: 'rdl', exerciseId: 'band-deadlift', variantId: 'band', setupIds: ['under-feet'], kind: 'loop', approved: false },
  { sourceId: 'calf_raise', exerciseId: 'band-calf-raise', variantId: 'band', setupIds: ['feet-hands-down'], kind: 'loop', approved: false,
    note: 'з резинкою, кінці в опущених руках; варіанти без резинки не покрито' },
  { sourceId: 'plank', exerciseId: 'plank', variantId: 'standard', setupIds: ['none'], kind: 'static', approved: false },
]
