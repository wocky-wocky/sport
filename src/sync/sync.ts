/**
 * Синхронізація зі спільною базою (server/sport_server.py). Локальна база лишається робочою:
 * застосунок не чекає мережі, а зміни відправляються, щойно сервер доступний.
 */
import type { AppData } from '../domain/types.ts'
import type { Repo } from '../storage/repo.ts'
import { emptyData, SCHEMA_VERSION } from '../storage/schema.ts'
import { validateData } from '../storage/validate.ts'
import { upgrade } from '../storage/migrate.ts'
import { photoIds } from '../storage/backup.ts'
import { seedBands } from '../domain/defaultBands.ts'
import { merge, same, shared } from './merge.ts'

export type SyncState = { status: 'off' | 'syncing' | 'saved' | 'offline' | 'error' | 'newer'; at: number | null; pending: boolean; detail?: string }
interface Base { rev: number; data: AppData }
const BASE = 'sync-base'

/** Сервер відповів, але відмовив (на відміну від «немає зв'язку»). */
class Refused extends Error {}

export class Syncer {
  state: SyncState = { status: 'off', at: null, pending: false }
  private base: Base | null = null
  private loaded = false
  private running: Promise<void> | null = null
  private again = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private listeners = new Set<() => void>()
  private repo: Repo
  private url: string
  private http: typeof fetch
  constructor(repo: Repo, url: string, http: typeof fetch = (...a) => fetch(...a)) { this.repo = repo; this.url = url; this.http = http }

  subscribe = (cb: () => void) => { this.listeners.add(cb); return () => { this.listeners.delete(cb) } }
  private set(s: Partial<SyncState>) { this.state = { ...this.state, detail: undefined, ...s }; this.listeners.forEach((l) => l()) }

  private async call(path: string, init: RequestInit = {}) {
    const r = await this.http(this.url + path, { cache: 'no-store', signal: AbortSignal.timeout(20000), ...init, headers: { 'X-Sport': '1', ...init.headers } })
    // проксі без сервера за ним — це «немає зв'язку», а не відмова
    if (r.status >= 502 && r.status <= 504) throw new Error(`HTTP ${r.status}`)
    if (!r.ok && r.status !== 409 && r.status !== 404) throw new Refused(`сервер відповів ${r.status}`)
    return r
  }

  /** Після зміни даних — невдовзі; кілька змін поспіль ідуть одним записом. */
  soon(ms = 800) { clearTimeout(this.timer); this.timer = setTimeout(() => void this.now(), ms) }

  now(): Promise<void> {
    if (this.running) { this.again = true; return this.running }
    this.running = (async () => {
      do { this.again = false; await this.round() } while (this.again)
    })().finally(() => { this.running = null })
    return this.running
  }

  private dirty() { return !this.base || !same(shared(this.repo.data), this.base.data) }

  private async round() {
    try {
      if (!this.loaded) { this.base = (await this.repo.backend.readStash(BASE)) as Base | null; this.loaded = true }
      this.set({ status: 'syncing', pending: this.dirty() })
      for (let attempt = 0; attempt < 5; attempt++) if (await this.exchange()) { this.set({ status: 'saved', at: Date.now(), pending: this.dirty() }); if (this.state.pending) this.again = true; return }
      throw new Refused('дані постійно змінює інший пристрій')
    } catch (e) {
      if (e instanceof Newer) this.set({ status: 'newer', pending: this.dirty() })
      else this.set({ status: e instanceof Refused ? 'error' : 'offline', pending: this.dirty(), detail: e instanceof Refused ? e.message : undefined })
    }
  }

  private async keep(base: Base) { this.base = base; await this.repo.backend.stash(BASE, base).catch(() => {}) }

  /** Один обмін: забрати нове, об'єднати, відправити своє. false — нас випередили, повторити. */
  private async exchange(): Promise<boolean> {
    const r = await this.call(`api/state?since=${this.base?.rev ?? 0}`)
    if (r.status !== 204) {
      if (r.status !== 200) throw new Refused(`сервер відповів ${r.status}`)
      const got = (await r.json()) as { rev: number; data: unknown }
      if (got.data) {
        if (Number((got.data as AppData).schemaVersion) > SCHEMA_VERSION) throw new Newer()
        const checked = validateData(upgrade(got.data))
        if (!checked.ok) throw new Refused(`дані в базі не пройшли перевірку: ${checked.errors[0]}`)
        const server = shared(checked.data)
        await this.download(server)
        // синхронно з читанням стану: зміни, зроблені під час завантаження, не губляться
        // старіша база, ніж ми бачили (відновлена з копії): нічого не вважати видаленим, лише додати своє
        const from = this.base && got.rev >= this.base.rev ? this.base.data : shared(seedBands(emptyData()))
        const next = merge(from, this.repo.data, server)
        const valid = validateData(next)
        if (!valid.ok) throw new Refused(`не вдалося об'єднати: ${valid.errors[0]}`)
        if (!same(shared(next), shared(this.repo.data))) this.repo.update((d) => ({ ...next, revision: d.revision }))
        await this.keep({ rev: got.rev, data: server })
      } else this.base = null // база порожня (нова): відправимо все своє
    }
    await this.repo.flush()
    if (!this.dirty()) return true
    const mine = shared(this.repo.data)
    await this.upload(mine)
    const sent = await this.call('api/state', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ base: this.base?.rev ?? 0, data: mine }) })
    if (sent.status === 409) return false
    if (!sent.ok) throw new Refused(`сервер відповів ${sent.status}`)
    await this.keep({ rev: ((await sent.json()) as { rev: number }).rev, data: mine })
    return true
  }

  private async download(d: AppData) {
    for (const id of photoIds(d)) {
      if (await this.repo.backend.getBlob(id)) continue
      const r = await this.call(`api/photos/${encodeURIComponent(id)}`)
      if (r.ok) await this.repo.backend.putBlob(id, await r.blob()).catch(() => {})
    }
  }

  private async upload(d: AppData) {
    const ids = photoIds(d)
    if (!ids.length) return
    const have = new Set((await (await this.call('api/photos')).json()) as string[])
    for (const id of ids) {
      const blob = have.has(id) ? null : await this.repo.backend.getBlob(id)
      if (blob) await this.call(`api/photos/${encodeURIComponent(id)}`, { method: 'PUT', headers: { 'Content-Type': blob.type }, body: blob })
    }
  }
}
class Newer extends Error {}
