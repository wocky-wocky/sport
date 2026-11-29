/**
 * Репозиторій даних: завантаження з міграцією, послідовні записи з перевіркою ревізії,
 * синхронне дзеркало активного тренування (на випадок, якщо браузер уб'є сторінку до запису в БД).
 */
import type { AppData } from '../domain/types.ts'
import type { Backend } from './backend.ts'
import { emptyData } from './schema.ts'
import { validateData } from './validate.ts'
import { isV1, migrateV1, V1_KEY } from './migrate.ts'

export const MIRROR_KEY = 'sport.v2.active'
export type KeyStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export type SaveError = 'quota' | 'conflict' | 'other'
export type Loaded =
  | { status: 'ok'; data: AppData; migrated: boolean }
  | { status: 'corrupt'; errors: string[]; raw: unknown }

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
      const checked = validateData(raw)
      if (!checked.ok) {
        await this.backend.stash(`corrupt-${Date.now()}`, raw)
        return { status: 'corrupt', errors: checked.errors, raw }
      }
      this.stored = checked.data.revision
      this.data = this.withMirror(checked.data)
      this.emit()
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
    this.data = this.withMirror(emptyData())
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
        const quota = e instanceof Error && (e.name === 'QuotaExceededError' || /quota/i.test(e.message))
        this.onError(quota ? 'quota' : 'other', String(e))
        break
      }
    }
    this.writing = null
  }

  async flush() { while (this.writing) await this.writing }

  async reload() {
    const checked = validateData(await this.backend.read())
    if (!checked.ok) return
    this.stored = checked.data.revision
    this.data = checked.data
    this.mirror.removeItem(MIRROR_KEY)
    this.emit()
  }

  /** Повна заміна (імпорт, міграція, скидання). Попередні дані зберігаються окремо. */
  async replace(data: AppData) {
    await this.flush()
    const current = await this.backend.read()
    if (current != null) await this.backend.stash('before-replace', current)
    const base = current && typeof current === 'object' ? Number((current as AppData).revision) || 0 : 0
    const next = { ...data, revision: base + 1 }
    if (!(await this.backend.write(next, base))) throw new Error('Дані змінились під час запису — спробуйте ще раз')
    this.stored = next.revision
    this.data = next
    this.mirror.removeItem(MIRROR_KEY)
    this.emit()
  }
}
