/** Зв'язок репозиторію даних із React. */
import { useSyncExternalStore } from 'react'
import { IdbBackend, LocalStorageBackend, type Backend } from '../storage/backend.ts'
import { Repo, type Loaded } from '../storage/repo.ts'
import type { AppData } from '../domain/types.ts'
import { DB_NAME } from '../media/config.ts'
import { resumeAudio } from '../services/audio.ts'
import { canUpdateNow } from './update.ts'
import { Syncer, type SyncState } from '../sync/sync.ts'

export let repo: Repo

export type Notice = 'quota' | 'conflict' | 'other' | 'newer' | 'migrated' | 'fallback' | 'update' | null
let notice: Notice = null
const noticeListeners = new Set<() => void>()
export const setNotice = (n: Notice) => { notice = n; noticeListeners.forEach((l) => l()) }
export const useNotice = () => useSyncExternalStore((cb) => { noticeListeners.add(cb); return () => noticeListeners.delete(cb) }, () => notice)

export let applyUpdate: () => void = () => location.reload()
export const onUpdateReady = (apply: () => void) => {
  let started = false
  const attempt = () => {
    if (started || !repo?.data || !canUpdateNow(location.hash, !!repo.data.active)) return
    started = true
    void repo.flush().finally(apply)
  }
  applyUpdate = apply
  setNotice('update')
  attempt()
  window.addEventListener('hashchange', attempt)
  document.addEventListener('visibilitychange', attempt)
}

export async function initStore(): Promise<Loaded> {
  let backend: Backend
  let fallback = false
  try { backend = await IdbBackend.open(DB_NAME) } catch { backend = new LocalStorageBackend(localStorage); fallback = true }
  repo = new Repo(backend, localStorage)
  repo.onError = (e) => setNotice(e)
  // інші вкладки підхоплюють запис одразу, а не перезаписують його
  const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('sport-data')
  repo.onSaved = () => channel?.postMessage(repo.data.revision)
  if (channel) channel.onmessage = (e) => { if (Number(e.data) > repo.data.revision) void syncFromStorage() }
  const loaded = await repo.load()
  if (fallback) setNotice('fallback')
  else if (loaded.status === 'ok' && loaded.migrated) setNotice('migrated')
  // просимо браузер не вичищати дані (гарантії це не дає)
  void navigator.storage?.persist?.().catch(() => false)
  if (SYNC) startSync()
  window.addEventListener('pagehide', () => { void repo.flush() })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return
    resumeAudio()
    // повторити запис, що не вдався, і лише тоді читати
    void syncFromStorage()
  })
  return loaded
}

/** Спільна база є лише у версії, яку віддає власний сервер (`VITE_SYNC=1`); на GitHub Pages її немає. */
export const SYNC = import.meta.env?.VITE_SYNC === '1'
let syncer: Syncer | null = null
const OFF: SyncState = { status: 'off', at: null, pending: false }
const never = () => () => {}
export const useSync = (): SyncState => useSyncExternalStore(syncer?.subscribe ?? never, () => syncer?.state ?? OFF)
export const syncNow = () => syncer?.now()

function startSync() {
  const s = syncer = new Syncer(repo, import.meta.env.BASE_URL)
  let seen = repo.data
  repo.subscribe(() => {
    // хід самого тренування не відправляється, тому не смикаємо сервер щосекунди
    const { active: _a, revision: _r, ...now } = repo.data, { active: _b, revision: _q, ...old } = seen
    seen = repo.data
    if (Object.keys(now).some((k) => now[k as keyof typeof now] !== old[k as keyof typeof old])) s.soon()
  })
  window.addEventListener('online', () => s.soon(0))
  // згорнули застосунок — відправити одразу; відкрили — забрати нове
  document.addEventListener('visibilitychange', () => { void s.now() })
  setInterval(() => { if (!document.hidden) void s.now() }, 60000)
  void s.now()
}

/** Якщо інша вкладка записала новішу версію — підхопити її. */
async function syncFromStorage() {
  await repo.flush()
  const raw = (await repo.backend.read().catch(() => null)) as AppData | null
  if (raw && !repo.unsaved && raw.revision > repo.data.revision) await repo.reload()
}

export const useData = (): AppData => useSyncExternalStore(repo.subscribe, () => repo.data)
export const update = (change: (d: AppData) => AppData) => repo.update(change)
