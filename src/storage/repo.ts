/**
 * Репозиторій даних: завантаження з міграцією, послідовні записи з перевіркою ревізії,
 * синхронне дзеркало активного тренування (на випадок, якщо браузер уб'є сторінку до запису в БД).
 */
import type { AppData } from '../domain/types.ts'
import { PREVIOUS, type Backend } from './backend.ts'
import { emptyData, SCHEMA_VERSION } from './schema.ts'
import { validateData } from './validate.ts'
import { photoIds } from './backup.ts'
import { seedBands } from '../domain/defaultBands.ts'
import { isV1, isV2, isV3, isV4, migrateV1, upgrade, V1_KEY } from './migrate.ts'

export const MIRROR_KEY = 'sport.v2.active'
export type KeyStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export type SaveError = 'quota' | 'conflict' | 'other' | 'newer'

const isOld = (raw: unknown) => isV2(raw) || isV3(raw) || isV4(raw)
const isNewer = (raw: unknown) => !!raw && typeof raw === 'object' && Number((raw as { schemaVersion?: unknown }).schemaVersion) > SCHEMA_VERSION
export type Loaded =
  | { status: 'ok'; data: AppData; migrated: boolean }
  | { status: 'corrupt'; errors: string[]; raw: unknown }
  /** Дані записала новіша версія застосунку — стара не повинна їх чіпати. */
  | { status: 'newer' }

const sameContent = (a: unknown, b: AppData) => JSON.stringify({ ...(a as AppData), revision: 0 }) === JSON.stringify({ ...b, revision: 0 })

export type PreviousCopy =
  | { ok: true; savedAt: string | null; data: AppData; missingPhotos: number }
  | { ok: false; savedAt: string | null; error: string }

export class Repo {
  data: AppData = emptyData()
  /** Ревізія, яка точно лежить у сховищі. */
  private stored = 0
  private pending: AppData | null = null
  private writing: Promise<void> | null = null
  private listeners = new Set<() => void>()
  onError: (e: SaveError, detail: string) => void = () => {}
  onSaved: () => void = () => {}
  readonly backend: Backend
  private mirror: KeyStore

  constructor(backend: Backend, mirror: KeyStore) { this.backend = backend; this.mirror = mirror }

  subscribe = (cb: () => void) => { this.listeners.add(cb); return () => { this.listeners.delete(cb) } }
  private emit() { this.listeners.forEach((l) => l()) }

  async load(): Promise<Loaded> {
    const raw = await this.backend.read()
    if (raw != null) {
      if (isNewer(raw)) return { status: 'newer' }
      if (isOld(raw)) {
        const upgraded = validateData(upgrade(raw))
        if (upgraded.ok) {
          await this.backend.stash(`before-upgrade-v${(raw as { schemaVersion: number }).schemaVersion}`, raw)
          const base = (raw as { revision?: number }).revision ?? 0
          // дзеркало старої версії накладаємо до запису, щоб не загубити активне тренування
          const data = { ...seedBands(this.withMirror(upgraded.data)), revision: base + 1 }
          if (!(await this.backend.write(data, base))) return this.load()
          this.stored = data.revision
          this.data = data
          this.mirror.removeItem(MIRROR_KEY)
          this.emit()
          return { status: 'ok', data, migrated: false }
        }
      }
      const checked = validateData(raw)
      if (!checked.ok) {
        await this.backend.stash(`corrupt-${Date.now()}`, raw)
        return { status: 'corrupt', errors: checked.errors, raw }
      }
      this.stored = checked.data.revision
      this.data = this.withMirror(checked.data)
      this.emit()
      this.update(seedBands)
      return { status: 'ok', data: this.data, migrated: false }
    }
    const old = this.mirror.getItem(V1_KEY)
    if (old) {
      let parsed: unknown
      try { parsed = JSON.parse(old) } catch { return { status: 'corrupt', errors: ['Дані попередньої версії не читаються'], raw: old } }
      if (isV1(parsed)) {
        await this.replace(migrateV1(parsed))
        return { status: 'ok', data: this.data, migrated: true }
      }
    }
    // новий профіль: резинки доступні одразу, запис — разом із першою зміною
    this.data = seedBands(this.withMirror(emptyData()))
    this.stored = 0
    this.emit()
    return { status: 'ok', data: this.data, migrated: false }
  }

  private withMirror(data: AppData): AppData {
    try {
      const m = JSON.parse(this.mirror.getItem(MIRROR_KEY) ?? 'null') as { revision: number; active: AppData['active'] } | null
      // порожнє дзеркало нічого не стирає: якщо підсумок не встиг записатись, тренування можна завершити ще раз
      if (!m?.active || m.revision <= data.revision) return data
      if (data.history.some((h) => h.id === m.active!.id)) return data
      const merged = validateData({ ...data, revision: data.revision, active: m.active })
      return merged.ok ? merged.data : data
    } catch { return data }
  }

  /** Застосувати зміну. Повертається одразу; запис у сховище йде чергою. */
  update(change: (d: AppData) => AppData) {
    const next = change(this.data)
    if (next === this.data) return
    this.data = { ...next, revision: this.data.revision + 1 }
    try {
      this.mirror.setItem(MIRROR_KEY, JSON.stringify({ revision: this.data.revision, active: this.data.active }))
    } catch { /* помилку покаже основний запис */ }
    this.emit()
    this.pending = this.data
    this.writing ??= this.drain()
  }

  private async drain() {
    await Promise.resolve()
    while (this.pending) {
      const data = this.pending
      this.pending = null
      try {
        if (await this.backend.write(data, this.stored)) { this.stored = data.revision; this.onSaved() }
        else {
          // інша вкладка записала раніше — беремо її дані, щоб не затерти
          this.pending = null
          await this.reload()
          this.onError('conflict', '')
        }
      } catch (e) {
        // залишаємо в черзі: наступна зміна чи flush спробує ще раз
        this.pending ??= data
        const quota = e instanceof Error && (e.name === 'QuotaExceededError' || /quota/i.test(e.message))
        this.onError(quota ? 'quota' : 'other', String(e))
        break
      }
    }
    this.writing = null
  }

  async flush() {
    if (!this.writing && this.pending) this.writing = this.drain()
    while (this.writing) await this.writing
  }

  /** Є зміни, які не вдалося записати. */
  get unsaved() { return !!this.pending && !this.writing }

  async reload() {
    const raw = await this.backend.read()
    if (isNewer(raw)) { this.onError('newer', ''); return }
    const checked = validateData(upgrade(raw))
    if (!checked.ok) return
    this.stored = checked.data.revision
    this.data = checked.data
    this.mirror.removeItem(MIRROR_KEY)
    this.emit()
  }

  /** Копія, збережена перед останньою заміною даних: перевірена, але ще не застосована. */
  async previousCopy(): Promise<PreviousCopy | null> {
    const raw = await this.backend.readStash(PREVIOUS)
    if (raw == null) return null
    // копії UX.2 зберігались без дати
    const { backupSavedAt, ...content } = (typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    const savedAt = typeof backupSavedAt === 'string' ? backupSavedAt : null
    if (isNewer(content)) return { ok: false, savedAt, error: 'Копію створено новішою версією застосунку.' }
    const checked = validateData(upgrade(content))
    if (!checked.ok) return { ok: false, savedAt, error: `Копія пошкоджена: ${checked.errors.slice(0, 3).join('; ')}` }
    let missingPhotos = 0
    for (const id of photoIds(checked.data)) if (!(await this.backend.getBlob(id).catch(() => null))) missingPhotos++
    return { ok: true, savedAt, data: checked.data, missingPhotos }
  }

  /**
   * Повна заміна (імпорт, міграція, відновлення, скидання). Нові дані й копія попередніх записуються
   * разом. Якщо метод кинув помилку — не змінилось нічого, і незаписані зміни лишаються в черзі.
   */
  async replace(source: AppData) {
    const data = seedBands(source)
    await this.flush()
    // незаписані старі зміни не повинні згодом перекрити імпорт
    const unsaved = this.pending
    this.pending = null
    try {
      const current = await this.backend.read()
      const base = current && typeof current === 'object' ? Number((current as AppData).revision) || 0 : 0
      const next = { ...data, revision: base + 1 }
      // якщо щось не записалось, найсвіжіший стан — у пам'яті, а не в сховищі
      const before = unsaved ? this.data : current
      // повторний імпорт того самого не повинен затерти запасну копію власних даних
      const previous = before != null && !sameContent(before, data) ? { ...(before as object), backupSavedAt: new Date().toISOString() } : undefined
      if (!(await this.backend.write(next, base, previous))) throw new Error('Дані змінились під час запису — спробуйте ще раз')
      this.pending = null
      this.stored = next.revision
      this.data = next
      this.mirror.removeItem(MIRROR_KEY)
      this.emit()
    } catch (e) {
      this.pending ??= unsaved
      throw e
    }
  }
}
