import { useState } from 'react'
import type { Exercise, Load } from '../domain/types.ts'
import { demoLoad, fallbackMedia, resolveMedia, type Media } from './adapter.ts'
import Viewer3D from '../viewer3d/Exercise3D.tsx'
import { IconDumbbell } from '../ui/icons.tsx'

export default function ExerciseMedia({ ex, load, compact = false }: { ex: Exercise; load?: Load; compact?: boolean }) {
  const shown = load ?? demoLoad(ex)
  const [broken, setBroken] = useState<string | null>(null)
  const [alt, setAlt] = useState(false)
  let media: Media = resolveMedia(ex.id, shown, import.meta.env.BASE_URL)
  if ((media.kind === 'video' || media.kind === 'image') && broken === media.src) media = fallbackMedia(ex.id, shown)

  if (media.kind === 'video' || media.kind === 'image') {
    const { src, altPoster } = media
    return (
      <div className={`media ${compact ? 'compact' : ''}`}>
        {alt && altPoster ? <img src={altPoster} alt={`${ex.name}: інший ракурс`} />
          : media.kind === 'video' ? <video key={src} src={src} poster={media.poster} autoPlay loop muted playsInline preload="auto" aria-label={`Демонстрація: ${ex.name}`} onError={() => setBroken(src)} />
          : <img src={src} alt={`Правильна поза: ${ex.name}`} onError={() => setBroken(src)} />}
        {altPoster && <button className="media-alt" aria-pressed={alt} onClick={() => setAlt(!alt)}>Ракурс {alt ? '2' : '1'}</button>}
      </div>
    )
  }
  if (media.kind === 'model3d') return <Viewer3D key={media.id} id={media.id} compact={compact} />
  return (
    <div className={`placeholder-media ${compact ? 'compact' : ''}`}>
      <IconDumbbell size={36} />
      <span>Для цього варіанта й способу демонстрації ще немає</span>
    </div>
  )
}
