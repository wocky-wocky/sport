/**
 * Стандартні резинки (UX.4.1) — звичайні записи того самого каталогу `bands`, які людина може
 * редагувати, вимикати й видаляти. Довжина, товщина й виробник невідомі, тому порожні.
 * Заявлений опір — діапазон, а не вага: алгоритм його не використовує, складність задає порядок списку.
 */
import type { AppData, Band } from './types.ts'

const powerBand = (id: string, name: string, color: string, widthMm: number, min: number, max: number): Band => ({
  id, name, color, maker: '', lengthCm: null, lengthKind: 'unknown', widthMm, thicknessMm: null,
  resistance: { min, max, unit: 'kg', conditions: '' }, status: 'available', condition: 'unknown', photoId: null,
  notes: 'Довга плоска замкнена петля (power band)', createdAt: '2026-12-01T00:00:00.000Z',
})

/** Від найлегшої. Ідентифікатори сталі: на них посилаються калібрування й історія. */
export const DEFAULT_BANDS: readonly Band[] = [
  powerBand('pb-13-red', 'Червона', '#e5383b', 13, 7, 16),
  powerBand('pb-22-black', 'Чорна', '#111111', 22, 11, 30),
  powerBand('pb-32-purple', 'Фіолетова', '#7048e8', 32, 16, 45),
  powerBand('pb-45-green', 'Зелена', '#37b24d', 45, 25, 65),
]

const kg = (b: Band) => (b.resistance?.max == null ? null : b.resistance.max * (b.resistance.unit === 'kg' ? 1 : 0.45359237))

/**
 * Чи резинка людини — та сама, що стандартна: той самий колір без суперечливих даних,
 * або ті самі ширина й діапазон опору (колір міг бути вибраний іншим відтінком).
 */
export function sameBand(own: Band, std: Band) {
  if (own.id === std.id) return true
  const r = own.resistance, s = std.resistance!
  const widthFits = own.widthMm == null || own.widthMm === std.widthMm
  const rangeFits = (r?.min == null && r?.max == null) || (r!.unit === s.unit && (r!.min == null || r!.min === s.min) && (r!.max == null || r!.max === s.max))
  if (own.color.toLowerCase() === std.color && widthFits && rangeFits) return true
  return own.widthMm === std.widthMm && r?.unit === s.unit && r.min === s.min && r.max === s.max
}

/**
 * Один раз додати відсутні стандартні резинки. Наявні записи не змінюються й не переставляються.
 * `seededBands` пам'ятає вже опрацьовані, тому видалена чи вимкнена людиною резинка не повертається.
 * Нову ставимо перед першою явно важчою (за шириною, інакше за максимумом опору); якщо такої немає — в кінець.
 * Повертає той самий об'єкт, якщо робити нічого.
 */
export function seedBands(data: AppData): AppData {
  const seeded = new Set(data.seededBands)
  const todo = DEFAULT_BANDS.filter((d) => !seeded.has(d.id))
  if (!todo.length) return data
  const bands = [...data.bands]
  /** Резинки людини, впізнані як стандартні: їхня сила відома, навіть якщо поля порожні. */
  const known = new Map<string, Band>()
  const add: Band[] = []
  for (const std of todo) {
    const own = bands.find((b) => b.id === std.id) ?? bands.find((b) => !known.has(b.id) && sameBand(b, std))
    if (own) known.set(own.id, std)
    else add.push(std)
  }
  const heavier = (b: Band, std: Band) => {
    if (b.status === 'archived') return false
    const width = b.widthMm ?? known.get(b.id)?.widthMm
    if (width != null) return width > std.widthMm!
    const max = kg(b)
    return max != null && max > kg(std)!
  }
  for (const std of add) {
    const at = bands.findIndex((b) => heavier(b, std))
    known.set(std.id, std)
    bands.splice(at < 0 ? bands.length : at, 0, structuredClone(std))
  }
  return { ...data, bands, seededBands: [...seeded, ...todo.map((d) => d.id)] }
}
