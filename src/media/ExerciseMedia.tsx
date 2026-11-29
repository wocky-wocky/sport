import { useState } from 'react'
import type { Exercise } from '../domain/types.ts'
import { resolveMedia } from './adapter.ts'
import Viewer3D from '../viewer3d/Exercise3D.tsx'
import { IconDumbbell } from '../ui/icons.tsx'

export default function ExerciseMedia({ ex, variantId, compact = false }: { ex: Exercise; variantId?: string; compact?: boolean }) {
  const media = resolveMedia(ex.mediaId, variantId, import.meta.env.BASE_URL)
  const [broken, setBroken] = useState<string | null>(null)
  if (media.kind === 'video' && broken !== media.src) {
    return <video className={`media-video ${compact ? 'compact' : ''}`} src={media.src} poster={media.poster} autoPlay loop muted playsInline onError={() => setBroken(media.src)} />
  }
  if (media.kind === 'model3d') return <Viewer3D key={media.id} id={media.id} compact={compact} />
  return (
    <div className={`placeholder-media ${compact ? 'compact' : ''}`}>
      <IconDumbbell size={36} />
      <span>Анімація скоро</span>
    </div>
  )
}
