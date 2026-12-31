import type { SyncState } from '../sync/sync.ts'

export function syncText(s: SyncState) {
  const at = s.at ? new Date(s.at).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' }) : null
  if (s.status === 'newer') return 'Онови застосунок, щоб синхронізуватися'
  if (s.status === 'error') return 'Помилка бази'
  if (s.status === 'offline') return s.pending ? 'Немає зв’язку · зміни чекають відправлення' : 'Немає зв’язку з базою'
  if (s.status === 'saved' && !s.pending) return `Збережено в базі${at ? ` · ${at}` : ''}`
  return 'Зберігаю в базі…'
}
