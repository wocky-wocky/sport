import type { Band, Exercise, Load } from './types.ts'
import { allowedSetups, allowedVariants, isLoadAllowed, isVariantAllowed } from './availability.ts'
import { isUnilateral } from './sides.ts'

/** Порівнювати результати можна лише в межах одного ключа (варіант + резинка + спосіб). */
export const loadKey = (l: Load) => `${l.variantId}|${l.bandId ?? 'bw'}|${l.setupId}`

export const variantOf = (ex: Exercise, id: string) => ex.variants.find((v) => v.id === id)

export const isUsableBand = (b: Band) => b.status === 'available' && b.condition !== 'damaged'

/** Чи можна виконати вправу з цим навантаженням зараз. */
export function isLoadAvailable(ex: Exercise, load: Load, bands: Band[]) {
  const v = variantOf(ex, load.variantId)
  if (!v) return false
  if (!v.usesBand) return true
  return bands.some((b) => b.id === load.bandId && isUsableBand(b))
}

const usable = (bands: Band[]) => bands.filter(isUsableBand)

/**
 * Наступний щабель складності: спочатку важча резинка (той самий варіант і спосіб),
 * якщо такої немає — важчий варіант.
 */
export function stepLoad(ex: Exercise, load: Load, bands: Band[], dir: 'heavier' | 'lighter'): Load | null {
  const step = dir === 'heavier' ? 1 : -1
  const v = variantOf(ex, load.variantId)
  if (!v) return null
  // той самий варіант і спосіб — лише якщо їх досі пропонує програма
  if (v.usesBand && isLoadAllowed(ex, load)) {
    // індекс у повному списку: поточна резинка могла стати недоступною
    for (let i = bands.findIndex((b) => b.id === load.bandId) + step; i >= 0 && i < bands.length; i += step) {
      if (isUsableBand(bands[i])) return { ...load, bandId: bands[i].id }
    }
  }
  const list = usable(bands)
  for (let i = ex.variants.indexOf(v) + step; i >= 0 && i < ex.variants.length; i += step) {
    const next = ex.variants[i]
    if (!isVariantAllowed(ex, next)) continue
    if (!next.usesBand) return { variantId: next.id, bandId: null, setupId: 'none' }
    const band = dir === 'heavier' ? list[0] : list[list.length - 1]
    if (band) return { variantId: next.id, bandId: band.id, setupId: allowedSetups(ex, next)[0].id }
  }
  return null
}

/**
 * Чи `to` складніше за `from`: важчий варіант або (в тому ж варіанті) важча резинка.
 * Двостороннє й одностороннє виконання незіставні — жодне з них не «складніше».
 */
export function isHarder(ex: Exercise, from: Load, to: Load, bands: Band[]) {
  if (isUnilateral(ex.id, from) !== isUnilateral(ex.id, to)) return false
  const v = (l: Load) => ex.variants.findIndex((x) => x.id === l.variantId)
  if (v(from) !== v(to)) return v(to) > v(from)
  const b = (l: Load) => bands.findIndex((x) => x.id === l.bandId)
  return b(to) > b(from)
}

/** Консервативна стартова пропозиція: типовий (доступний) варіант і найлегша доступна резинка. */
export function suggestLoad(ex: Exercise, bands: Band[]): Load | null {
  const allowed = allowedVariants(ex)
  const def = allowed.find((v) => v.id === ex.defaultVariant) ?? allowed[0]
  if (!def) return null
  const bodyweight = (id: string): Load => ({ variantId: id, bandId: null, setupId: 'none' })
  if (!def.usesBand) return bodyweight(def.id)
  const band = usable(bands)[0]
  if (!band) {
    const bw = allowed.find((v) => !v.usesBand)
    return bw ? bodyweight(bw.id) : null
  }
  return { variantId: def.id, bandId: band.id, setupId: allowedSetups(ex, def)[0].id }
}
