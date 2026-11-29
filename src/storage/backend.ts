/** Низькорівневе сховище. IndexedDB у браузері, пам'ять — у тестах, localStorage — запасний варіант. */
import type { AppData } from '../domain/types.ts'

export interface Backend {
  readonly kind: 'indexeddb' | 'localstorage' | 'memory'
  read(): Promise<unknown>
  /** Атомарний запис: лише якщо в сховищі та ревізія, від якої ми відштовхувались. */
  write(data: AppData, baseRevision: number): Promise<boolean>
  /** Копія «про всяк випадок» (перед імпортом, пошкоджені дані). */
  stash(name: string, value: unknown): Promise<void>
  readStash(name: string): Promise<unknown>
  getBlob(id: string): Promise<Blob | null>
  putBlob(id: string, blob: Blob): Promise<void>
  deleteBlob(id: string): Promise<void>
}

const revisionOf = (v: unknown) => (v && typeof v === 'object' && 'revision' in v ? Number((v as AppData).revision) : 0)

export class MemoryBackend implements Backend {
  readonly kind = 'memory' as const
  value: unknown = null
  stashed = new Map<string, unknown>()
  blobs = new Map<string, Blob>()
  async read() { return this.value == null ? null : structuredClone(this.value) }
  async write(data: AppData, base: number) {
    if (this.value != null && revisionOf(this.value) !== base) return false
    this.value = structuredClone(data); return true
  }
  async stash(name: string, v: unknown) { this.stashed.set(name, structuredClone(v)) }
  async readStash(name: string) { return this.stashed.has(name) ? structuredClone(this.stashed.get(name)) : null }
  async getBlob(id: string) { return this.blobs.get(id) ?? null }
  async putBlob(id: string, b: Blob) { this.blobs.set(id, b) }
  async deleteBlob(id: string) { this.blobs.delete(id) }
}

export class LocalStorageBackend implements Backend {
  readonly kind = 'localstorage' as const
  private store: Pick<Storage, 'getItem' | 'setItem'>
  constructor(store: Pick<Storage, 'getItem' | 'setItem'>) { this.store = store }
  async read() { const raw = this.store.getItem('sport.v2'); return raw ? JSON.parse(raw) : null }
  async write(data: AppData, base: number) {
    const current = await this.read()
    if (current && revisionOf(current) !== base) return false
    this.store.setItem('sport.v2', JSON.stringify(data)); return true
  }
  async stash(name: string, v: unknown) { this.store.setItem(`sport.stash.${name}`, JSON.stringify(v)) }
  async readStash(name: string) {
    const raw = this.store.getItem(`sport.stash.${name}`)
    try { return raw ? JSON.parse(raw) : null } catch { return raw }
  }
  async getBlob() { return null }
  async putBlob(): Promise<void> { throw new Error('Фото потребують IndexedDB, а він недоступний у цьому режимі браузера') }
  async deleteBlob() {}
}

const done = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
const committed = (t: IDBTransaction) => new Promise<void>((res, rej) => {
  t.oncomplete = () => res()
  t.onerror = () => rej(t.error)
  t.onabort = () => rej(t.error ?? new Error('Транзакцію скасовано'))
})

export class IdbBackend implements Backend {
  readonly kind = 'indexeddb' as const
  private db: IDBDatabase
  private constructor(db: IDBDatabase) { this.db = db }

  static open(name = 'sport'): Promise<IdbBackend> {
    return new Promise((res, rej) => {
      const req = indexedDB.open(name, 1)
      req.onupgradeneeded = () => { for (const s of ['main', 'blobs', 'stash']) req.result.createObjectStore(s) }
      req.onsuccess = () => {
        req.result.onversionchange = () => req.result.close()
        res(new IdbBackend(req.result))
      }
      req.onerror = () => rej(req.error)
      req.onblocked = () => rej(new Error('База заблокована іншою вкладкою'))
    })
  }

  private store(name: string, mode: IDBTransactionMode = 'readonly') { return this.db.transaction(name, mode).objectStore(name) }
  async read() { return (await done(this.store('main').get('data'))) ?? null }
  async write(data: AppData, base: number) {
    const t = this.db.transaction('main', 'readwrite')
    const s = t.objectStore('main')
    let ok = true
    const get = s.get('data')
    get.onsuccess = () => {
      if (get.result && revisionOf(get.result) !== base) ok = false
      else s.put(data, 'data')
    }
    await committed(t)
    return ok
  }
  private async put(store: string, key: string, value: unknown) {
    const t = this.db.transaction(store, 'readwrite'); t.objectStore(store).put(value, key); await committed(t)
  }
  stash(name: string, v: unknown) { return this.put('stash', name, v) }
  async readStash(name: string) { return (await done(this.store('stash').get(name))) ?? null }
  async getBlob(id: string) {
    const v = (await done(this.store('blobs').get(id))) as { type: string; bytes: ArrayBuffer } | undefined
    return v ? new Blob([v.bytes], { type: v.type }) : null
  }
  // байти замість Blob: старі версії iOS Safari ненадійно зберігають Blob в IndexedDB
  async putBlob(id: string, blob: Blob) { await this.put('blobs', id, { type: blob.type, bytes: await blob.arrayBuffer() }) }
  async deleteBlob(id: string) { const t = this.db.transaction('blobs', 'readwrite'); t.objectStore('blobs').delete(id); await committed(t) }
}
