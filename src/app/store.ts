/** Зв'язок репозиторію даних із React. */
import { useSyncExternalStore } from 'react'
import { IdbBackend, LocalStorageBackend, type Backend } from '../storage/backend.ts'
import { Repo, type Loaded } from '../storage/repo.ts'
import type { AppData } from '../domain/types.ts'

export let repo: Repo

export type Notice = 'quota' | 'conflict' | 'other' | 'migrated' | 'fallback' | 'update' | null
let notice: Notice = null
const noticeListeners = new Set<() => void>()
export const setNotice = (n: Notice) => { notice = n; noticeListeners.forEach((l) => l()) }
export const useNotice = () => useSyncExternalStore((cb) => { noticeListeners.add(cb); return () => noticeListeners.delete(cb) }, () => notice)

export let applyUpdate: () => void = () => location.reload()
export const onUpdateReady = (apply: () => void) => { applyUpdate = apply; setNotice('update') }

export async function initStore(): Promise<Loaded> {
  let backend: Backend
  let fallback = false
  try { backend = await IdbBackend.open() } catch { backend = new LocalStorageBackend(localStorage); fallback = true }
  repo = new Repo(backend, localStorage)
  repo.onError = (e) => setNotice(e)
  const loaded = await repo.load()
  if (fallback) setNotice('fallback')
  else if (loaded.status === 'ok' && loaded.migrated) setNotice('migrated')
  // просимо браузер не вичищати дані (гарантії це не дає)
  void navigator.storage?.persist?.().catch(() => false)
  window.addEventListener('pagehide', () => { void repo.flush() })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void syncFromStorage() })
  return loaded
}

/** Якщо інша вкладка записала новішу версію — підхопити її. */
async function syncFromStorage() {
  await repo.flush()
  const raw = (await repo.backend.read().catch(() => null)) as AppData | null
  if (raw && raw.revision > repo.data.revision) await repo.reload()
}

export const useData = (): AppData => useSyncExternalStore(repo.subscribe, () => repo.data)
export const update = (change: (d: AppData) => AppData) => repo.update(change)
