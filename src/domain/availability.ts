/**
 * Які варіанти та способи пропонує автоматична програма. Остаточний перелік затверджується
 * після F.2.9 — доти нічого не приховано. Приховування не чіпає історію та назви в ній.
 */
import type { Exercise, ExerciseId, Load, Setup, Variant } from './types.ts'

export interface HiddenOption {
  exerciseId: ExerciseId
  /** Без setupId ховається весь варіант; без variantId — спосіб у всіх варіантах. */
  variantId?: string
  setupId?: string
}

export const HIDDEN_OPTIONS: HiddenOption[] = []

const matches = (h: HiddenOption, id: ExerciseId, variantId: string, setupId: string | null) =>
  h.exerciseId === id && (h.variantId === undefined || h.variantId === variantId) &&
  (h.setupId === undefined ? h.variantId !== undefined : h.setupId === setupId)

export const isSetupAllowed = (ex: Exercise, variantId: string, setup: Setup | string) =>
  !HIDDEN_OPTIONS.some((h) => matches(h, ex.id, variantId, typeof setup === 'string' ? setup : setup.id))

export const allowedSetups = (ex: Exercise, variant: Variant) => ex.setups.filter((s) => isSetupAllowed(ex, variant.id, s))

/** Варіант доступний, якщо не прихований сам і (для резинки) має хоч один доступний спосіб. */
export function isVariantAllowed(ex: Exercise, variant: Variant) {
  if (HIDDEN_OPTIONS.some((h) => h.exerciseId === ex.id && h.variantId === variant.id && h.setupId === undefined)) return false
  return variant.usesBand ? allowedSetups(ex, variant).length > 0 : isSetupAllowed(ex, variant.id, 'none')
}

export const allowedVariants = (ex: Exercise) => ex.variants.filter((v) => isVariantAllowed(ex, v))

export function isLoadAllowed(ex: Exercise, load: Load) {
  const v = ex.variants.find((x) => x.id === load.variantId)
  return !!v && isVariantAllowed(ex, v) && isSetupAllowed(ex, v.id, load.setupId)
}
