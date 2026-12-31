import { useEffect, useRef, useState } from 'react'
import type { Exercise, Load, Side } from '../domain/types.ts'
import { demoLoad, fallbackMedia, resolveMedia, specFor, type Media } from './adapter.ts'
import type { ExerciseState } from '../domain/types.ts'
import Viewer3D from '../viewer3d/Exercise3D.tsx'
import { IconDumbbell } from '../ui/icons.tsx'
import { guideFor, isUnilateral, SIDE } from '../domain/sides.ts'

/**
 * `guide` — на екранах тренування: без демонстрації показати покрокову інструкцію, а не заглушку.
 * `side` — сторона в односторонній вправі (на тренуванні). Без неї, коли ролики окремі на кожну руку,
 * показується перемикач «Ліва / Права» (каталог, калібрування).
 */
export default function ExerciseMedia({ ex, load, compact = false, guide = false, side }: { ex: Exercise; load?: Load; compact?: boolean; guide?: boolean; side?: Side }) {
  const shown = load ?? demoLoad(ex)
  const [broken, setBroken] = useState<string | null>(null)
  const [alt, setAlt] = useState(false)
  const [pick, setPick] = useState<Side>('left')
  const sided = isUnilateral(ex.id, shown) && !!specFor(ex.id, shown)
  const chosen: Side | undefined = side ?? (sided ? pick : undefined)
  let media: Media = resolveMedia(ex.id, shown, import.meta.env.BASE_URL, undefined, { side: chosen })
  if ((media.kind === 'video' || media.kind === 'image') && broken === media.src) media = fallbackMedia(ex.id, shown)

  if (media.kind === 'video' || media.kind === 'image') {
    const { src, altPoster, aspect } = media
    const main = (
      <div className={`media ${compact ? 'compact' : ''}`} style={aspect ? { aspectRatio: String(aspect) } : undefined}>
        {alt && altPoster ? <img src={altPoster} alt={`${ex.name}: вигляд ззаду`} />
          : media.kind === 'video' ? <LoopVideo key={src} src={src} poster={media.poster} label={`Демонстрація: ${ex.name}${chosen ? `, ${SIDE[chosen].hand.toLowerCase()}` : ''}`} onError={() => setBroken(src)} />
          : <img src={src} alt={`Правильна поза: ${ex.name}`} onError={() => setBroken(src)} />}
        {altPoster && <button className="media-alt" aria-pressed={alt} onClick={() => setAlt(!alt)}>{alt ? 'Відео' : 'Вигляд ззаду'}</button>}
        {sided && side == null && (
          <div className="media-sides" role="group" aria-label="Сторона">
            {(['left', 'right'] as Side[]).map((s) => <button key={s} className={pick === s ? 'on' : ''} aria-pressed={pick === s} onClick={() => setPick(s)}>{SIDE[s].hand}</button>)}
          </div>
        )}
      </div>
    )
    if (!altPoster) return main
    // робочі м'язи ззаду: фото під роликом; на низьких екранах тренування замість нього — кнопка на ролику
    return (
      <div className="media-pair">
        {main}
        <figure className="media-back">
          <img src={altPoster} alt={`${ex.name}: робочі м’язи, вигляд ззаду`} width={720} height={576} />
          <figcaption>Вигляд ззаду</figcaption>
        </figure>
      </div>
    )
  }
  if (media.kind === 'model3d') return <Viewer3D key={media.id} id={media.id} compact={compact} />
  if (guide) {
    const text = guideFor(ex, shown)
    // прокручуваний блок має бути досяжним із клавіатури
    return (
      <div className="media-guide" role="region" tabIndex={0} aria-label={`Покрокова інструкція: ${ex.name}`}>
        <p className="t-label">Як виконувати</p>
        <ol className="steps">{text.technique.map((t) => <li key={t}>{t}</li>)}</ol>
        <ul className="guide-safety">{text.safety.map((t) => <li key={t}>{t}</li>)}</ul>
      </div>
    )
  }
  return (
    <div className={`placeholder-media ${compact ? 'compact' : ''}`}>
      <IconDumbbell size={36} />
      <span>Для цього варіанта й способу демонстрації ще немає. Техніка — текстом нижче.</span>
    </div>
  )
}

/**
 * Ролик по колу без звуку. Один елемент на екрані: preload лише для нього, інші не вантажаться.
 * iOS Safari/PWA: `muted` задаємо властивістю (атрибут React ненадійний), `playsInline`, без повноекранного режиму.
 * Автозапуск може бути заблокований (економія заряду, зменшений рух) — тоді видно постер, тап запускає.
 */
function LoopVideo({ src, poster, label, onError }: { src: string; poster?: string; label: string; onError: () => void }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    const v = ref.current
    if (!v) return
    v.muted = true; v.defaultMuted = true
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    const play = () => { if (!reduce) void v.play().then(() => setPaused(false), () => setPaused(true)); else setPaused(true) }
    const vis = () => { if (document.hidden) v.pause(); else if (!paused) play() }
    // iOS (режим енергозбереження) блокує автозапуск: перший дотик будь-де на сторінці запускає ролик
    const tap = () => { if (v.paused && !document.hidden) void v.play().then(() => setPaused(false), () => {}) }
    play()
    document.addEventListener('visibilitychange', vis)
    document.addEventListener('pointerdown', tap, { once: true })
    return () => { document.removeEventListener('visibilitychange', vis); document.removeEventListener('pointerdown', tap) }
  }, [src]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <video ref={(el) => { ref.current = el; if (el) { el.muted = true; el.setAttribute('muted', '') } }} src={src} poster={poster} autoPlay loop muted playsInline preload="auto" disablePictureInPicture disableRemotePlayback
        aria-label={label} onError={onError} onPlaying={() => setPaused(false)}
        onClick={() => { const v = ref.current; if (v?.paused) void v.play().catch(() => {}) }} />
      {paused && <button className="media-play" onClick={() => void ref.current?.play().catch(() => {})} aria-label="Запустити демонстрацію">▶</button>}
    </>
  )
}

/**
 * Мініатюра у списку: нерухомий перший кадр (WebP) способу, для якого є демонстрація. Відео тут не вантажимо,
 * щоб список не тягнув десять роликів; анімація — на сторінці вправи. Без демонстрації — нічого (null).
 */
export function MediaThumb({ ex, state }: { ex: Exercise; state?: ExerciseState }) {
  const load = state?.load ?? demoLoad(ex)
  const m = resolveMedia(ex.id, load, import.meta.env.BASE_URL, undefined, { side: 'left' })
  const src = m.kind === 'video' ? m.poster : m.kind === 'image' ? m.src : undefined
  if (!src) return null
  return <img className="thumb" src={src} alt="" loading="lazy" decoding="async" width={48} height={48} />
}
