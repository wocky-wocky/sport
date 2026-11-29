/** Резервна копія: експорт та імпорт із перевіркою формату й версії. */
import type { AppData } from '../domain/types.ts'
import type { Backend } from './backend.ts'
import { SCHEMA_VERSION } from './schema.ts'
import { validateData } from './validate.ts'
import { isV1, migrateV1, upgrade } from './migrate.ts'
import { browserDecoder, isWholeImage, type Decoder } from './images.ts'

export interface Backup {
  format: 'sport-backup'
  version: number
  exportedAt: string
  data: AppData
  photos: { id: string; type: string; base64: string }[]
}

function toBase64(bytes: Uint8Array) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
const isBase64 = (s: unknown) => typeof s === 'string' && s.length > 0 && s.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(s)
const fromBase64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

export const photoIds = (d: AppData) => [...d.photos.map((p) => p.id), ...d.bands.flatMap((b) => (b.photoId ? [b.photoId] : []))]

export async function buildBackup(data: AppData, backend: Backend, includePhotos: boolean, now = new Date()): Promise<Backup> {
  const photos: Backup['photos'] = []
  if (includePhotos) {
    for (const id of photoIds(data)) {
      const blob = await backend.getBlob(id)
      if (blob) photos.push({ id, type: blob.type, base64: toBase64(new Uint8Array(await blob.arrayBuffer())) })
    }
  }
  return { format: 'sport-backup', version: SCHEMA_VERSION, exportedAt: now.toISOString(), data, photos }
}

export type Parsed =
  | { ok: true; data: AppData; photos: Backup['photos']; summary: { exportedAt: string | null; workouts: number; bands: number; calibrations: number; photos: number; legacy: boolean } }
  | { ok: false; error: string }

export function parseBackup(text: string): Parsed {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { return { ok: false, error: 'Файл не є коректним JSON.' } }
  if (isV1(raw)) {
    const data = migrateV1(raw)
    return { ok: true, data, photos: [], summary: { exportedAt: null, workouts: data.history.length, bands: 0, calibrations: 0, photos: 0, legacy: true } }
  }
  const b = raw as Partial<Backup> | null
  if (!b || b.format !== 'sport-backup') return { ok: false, error: 'Це не резервна копія Sport.' }
  if (typeof b.version !== 'number' || b.version > SCHEMA_VERSION) return { ok: false, error: 'Копію створено новішою версією застосунку. Спершу онови застосунок.' }
  const checked = validateData(upgrade(b.data))
  if (!checked.ok) return { ok: false, error: `Дані пошкоджені: ${checked.errors.slice(0, 3).join('; ')}` }
  const photos = Array.isArray(b.photos) ? b.photos : []
  // усі фото перевіряються ДО будь-якого запису
  if (photos.some((p) => !p || typeof p.id !== 'string' || !p.id || !isBase64(p.base64) || !/^image\/(jpeg|png|webp)$/.test(p.type))
    || new Set(photos.map((p) => p.id)).size !== photos.length) {
    return { ok: false, error: 'Пошкоджені фотографії в копії.' }
  }
  const d = checked.data
  return { ok: true, data: d, photos, summary: { exportedAt: b.exportedAt ?? null, workouts: d.history.length, bands: d.bands.length, calibrations: d.calibrations.length, photos: photos.length, legacy: false } }
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])

export const BAD_PHOTOS = 'Пошкоджені фотографії в копії.'

/** Перевірити, що всі фото — справжні зображення. Нічого не записує. */
export async function verifyPhotos(photos: Backup['photos'], decode: Decoder = browserDecoder) {
  const decoded: { id: string; type: string; bytes: Uint8Array<ArrayBuffer> }[] = []
  for (const p of photos) {
    try {
      if (!isBase64(p.base64)) throw new Error('base64')
      const bytes = fromBase64(p.base64)
      if (!isWholeImage(bytes, p.type)) throw new Error('структура')
      await decode(new Blob([bytes], { type: p.type }))
      decoded.push({ id: p.id, type: p.type, bytes })
    } catch { throw new Error(BAD_PHOTOS) }
  }
  return decoded
}

/**
 * Записати фото з копії, не змінюючи жодного наявного: якщо під тим самим id лежить інше зображення,
 * нове отримує інший id (посилання в даних оновлюються). Так копія «до імпорту» лишається цілою.
 * Спершу перевіряються всі фото; при помилці запису прибираються щойно записані (`written`).
 */
export async function restorePhotos(photos: Backup['photos'], backend: Backend, data?: AppData, written: string[] = [], decode?: Decoder): Promise<AppData | undefined> {
  const decoded = await verifyPhotos(photos, decode)
  const renamed = new Map<string, string>()
  try {
    for (const p of decoded) {
      let id = p.id
      for (let n = 1; ; n++) {
        const old = await backend.getBlob(id)
        if (!old) { await backend.putBlob(id, new Blob([p.bytes], { type: p.type })); written.push(id); break }
        if (same(new Uint8Array(await old.arrayBuffer()), p.bytes)) break
        id = `${p.id}-i${n}`
      }
      if (id !== p.id) renamed.set(p.id, id)
    }
  } catch (e) {
    await removePhotos(written, backend)
    throw e
  }
  if (!data || !renamed.size) return data
  const to = (id: string) => renamed.get(id) ?? id
  return { ...data, photos: data.photos.map((p) => ({ ...p, id: to(p.id) })), bands: data.bands.map((b) => (b.photoId ? { ...b, photoId: to(b.photoId) } : b)) }
}

async function removePhotos(ids: string[], backend: Backend) {
  for (const id of ids) await backend.deleteBlob(id).catch(() => {})
}

/** Імпорт цілком: фото, потім дані. Якщо дані не записались, нові фото прибираються. */
export async function importBackup(parsed: { data: AppData; photos: Backup['photos'] }, backend: Backend, replace: (d: AppData) => Promise<void>, decode?: Decoder) {
  const written: string[] = []
  const data = (await restorePhotos(parsed.photos, backend, parsed.data, written, decode))!
  try { await replace(data) } catch (e) { await removePhotos(written, backend); throw e }
}
