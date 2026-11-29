/** Резервна копія: експорт та імпорт із перевіркою формату й версії. */
import type { AppData } from '../domain/types.ts'
import type { Backend } from './backend.ts'
import { SCHEMA_VERSION } from './schema.ts'
import { validateData } from './validate.ts'
import { isV1, migrateV1, upgrade } from './migrate.ts'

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
const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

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
  if (photos.some((p) => !p || typeof p.id !== 'string' || typeof p.base64 !== 'string' || !/^image\/(jpeg|png|webp)$/.test(p.type))) {
    return { ok: false, error: 'Пошкоджені фотографії в копії.' }
  }
  const d = checked.data
  return { ok: true, data: d, photos, summary: { exportedAt: b.exportedAt ?? null, workouts: d.history.length, bands: d.bands.length, calibrations: d.calibrations.length, photos: photos.length, legacy: false } }
}

/** Спершу фото, потім дані: невдалий запис фото не залишить напівімпортований стан. */
export async function restorePhotos(photos: Backup['photos'], backend: Backend) {
  for (const p of photos) await backend.putBlob(p.id, new Blob([fromBase64(p.base64)], { type: p.type }))
}
