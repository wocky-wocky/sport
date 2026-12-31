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

/** Резинка для старту: рекомендована для вправи; якщо її немає — найближча легша, інакше найлегша доступна. */
export function startBandFor(ex: Exercise, bands: Band[], setupId?: string): Band | undefined {
  const start = ex.setups.find((s) => s.id === setupId)?.startBand ?? ex.startBand
  for (let i = bands.findIndex((b) => b.id === start); i >= 0; i--) if (isUsableBand(bands[i])) return bands[i]
  return usable(bands)[0]
}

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
    const band = dir === 'heavier' ? startBandFor(ex, bands) : list[list.length - 1]
    if (band) return { variantId: next.id, bandId: band.id, setupId: allowedSetups(ex, next)[0].id }
  }
  return null
}

/** На скількох повтореннях зупиняти тест: далі він лише забирає час, навантаження вже замале. */
export const testCap = (ex: Exercise) => ex.range[1] * 2

/**
 * Що пробувати після надто легкого тесту. Зазвичай наступний щабель; якщо повторень було значно забагато —
 * через один: пропускаємо варіант із власною вагою (від 2 меж діапазону) чи резинку (від 4).
 */
export function harderAfter(ex: Exercise, load: Load, bands: Band[], value: number): Load | null {
  const next = stepLoad(ex, load, bands, 'heavier')
  if (!next || ex.metric === 'seconds') return next
  const far = next.bandId ? !!load.bandId && value >= ex.range[1] * 4 : value >= testCap(ex)
  return (far && stepLoad(ex, next, bands, 'heavier')) || next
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

/** Стартова пропозиція: типовий (доступний) варіант і рекомендована для вправи резинка. */
export function suggestLoad(ex: Exercise, bands: Band[]): Load | null {
  const allowed = allowedVariants(ex)
  const def = allowed.find((v) => v.id === ex.defaultVariant) ?? allowed[0]
  if (!def) return null
  const bodyweight = (id: string): Load => ({ variantId: id, bandId: null, setupId: 'none' })
  if (!def.usesBand) return bodyweight(def.id)
  const band = startBandFor(ex, bands)
  if (!band) {
    const bw = allowed.find((v) => !v.usesBand)
    return bw ? bodyweight(bw.id) : null
  }
  return { variantId: def.id, bandId: band.id, setupId: allowedSetups(ex, def)[0].id }
}
