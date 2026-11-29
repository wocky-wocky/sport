/**
 * Проста SVG-схема (не анатомія). Приймає лише числа на м'яз, тож її можна замінити
 * рендерами аватара без зміни статистики.
 */
import type { MuscleId } from '../../domain/types.ts'
import { MUSCLE_LABEL } from '../../domain/catalog.ts'

/** [м'яз, cx, cy, rx, ry, симетрично] у полі 120×250. */
type Zone = [MuscleId, number, number, number, number, boolean]
const FRONT: Zone[] = [
  ['deltoids', 36, 52, 8, 9, true], ['chest', 49, 60, 10, 9, true], ['biceps', 30, 74, 6, 13, true], ['forearms', 23, 105, 5, 15, true],
  ['abs', 60, 90, 11, 20, false], ['quads', 48, 150, 9, 28, true], ['calves', 47, 207, 6, 18, true],
]
const BACK: Zone[] = [
  ['traps', 60, 48, 16, 8, false], ['reardelts', 36, 53, 8, 8, true], ['rhomboids', 53, 64, 6, 9, true], ['triceps', 30, 74, 6, 13, true],
  ['forearms', 23, 105, 5, 15, true], ['lats', 47, 80, 8, 15, true], ['lowerback', 60, 101, 11, 9, false], ['glutes', 50, 120, 10, 11, true],
  ['hamstrings', 48, 158, 8, 23, true], ['calves', 47, 205, 7, 19, true],
]

function Body({ zones, level, title }: { zones: Zone[]; level: (m: MuscleId) => number; title: string }) {
  return (
    <figure>
      <svg viewBox="0 0 120 250" role="img" aria-label={title}>
        <g className="body">
          <circle cx="60" cy="22" r="14" />
          <path d="M42 40h36l12 14-4 8-10-6-3 30 2 30-4 4H51l-4-4 2-30-3-30-10 6-4-8z" />
          <path d="M36 50 25 70l-10 54 9 3 12-48 5-18zM84 50l11 20 10 54-9 3-12-48-5-18z" />
          <path d="M47 118h12l-2 62-4 58H43l-2-58zM61 118h12l6 62-2 58H67l-4-58z" />
        </g>
        {zones.flatMap(([m, cx, cy, rx, ry, mirror]) => (mirror ? [cx, 120 - cx] : [cx]).map((x) => (
          <ellipse key={`${m}${x}`} cx={x} cy={cy} rx={rx} ry={ry} className="zone" style={{ opacity: level(m) }}><title>{MUSCLE_LABEL[m]}</title></ellipse>
        )))}
      </svg>
      <figcaption>{title}</figcaption>
    </figure>
  )
}

export default function MuscleMap({ load }: { load: Partial<Record<MuscleId, number>> }) {
  const max = Math.max(0, ...Object.values(load))
  const level = (m: MuscleId) => (load[m] ? 0.25 + 0.75 * (load[m]! / max) : 0)
  return <div className="musclemap"><Body zones={FRONT} level={level} title="Спереду" /><Body zones={BACK} level={level} title="Ззаду" /></div>
}
