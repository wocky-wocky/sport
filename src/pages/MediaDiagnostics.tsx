/** Лише тестова збірка MHR: що саме бачить цей браузер (service worker, кеш, кодек, автозапуск, Range) і скидання кешу. */
import { useState } from 'react'
import { allVideoUrls } from '../media/adapter.ts'
import { MEDIA_CACHE_NAME } from '../media/cachePolicy.ts'

async function run(): Promise<string[]> {
  const base = import.meta.env.BASE_URL, out: string[] = []
  out.push(`Service worker: ${navigator.serviceWorker?.controller ? 'керує сторінкою' : 'не керує (перезавантаж сторінку)'}`)
  const v = document.createElement('video')
  out.push(`H.264 High: ${v.canPlayType('video/mp4; codecs="avc1.640020"') || 'ні'}`)
  try { const c = await caches.open(MEDIA_CACHE_NAME); out.push(`Кеш відео: ${(await c.keys()).length} з ${allVideoUrls(base).length}`) } catch { out.push('Кеш відео: недоступний') }
  const urls = allVideoUrls(base)
  const codes: string[] = []
  for (const u of urls) { try { const r = await fetch(u, { headers: { Range: 'bytes=0-1' }, cache: 'no-store' }); codes.push(`${u.split('/').pop()} ${r.status}`) } catch { codes.push(`${u.split('/').pop()} помилка`) } }
  out.push(`Range: ${codes.join(', ')}`)
  v.muted = true; v.playsInline = true; v.src = `${base}media/curl-v1.mp4`
  const play = await v.play().then(() => 'дозволений', (e) => `заблокований (${e?.name ?? 'помилка'}), перевір режим енергозбереження`)
  out.push(`Автозапуск: ${play}`); v.pause()
  return out
}

export default function MediaDiagnostics() {
  const [lines, setLines] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const reset = async () => {
    setBusy(true)
    try { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); for (const k of await caches.keys()) await caches.delete(k) } catch { /* без SW нічого скидати */ }
    location.reload()
  }
  return (
    <div className="card stack" style={{ marginTop: 'var(--s3)' }}>
      <p className="item-title">Тест MHR: діагностика відео</p>
      <div className="row">
        <button className="btn ghost grow" disabled={busy} onClick={() => { setBusy(true); void run().then(setLines).finally(() => setBusy(false)) }}>Перевірити</button>
        <button className="btn ghost grow" disabled={busy} onClick={() => void reset()}>Скинути кеш</button>
      </div>
      {lines.map((l) => <p key={l} className="t-cap">{l}</p>)}
    </div>
  )
}
