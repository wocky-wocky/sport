import type { Day } from '../../domain/types.ts'
import { fmtShort } from '../format.ts'

/** Проста лінія значень у часі. Одна серія = одне навантаження. */
export default function Chart({ points, unit, label }: { points: { date: Day; value: number }[]; unit: string; label: string }) {
  const W = 320, H = 120, pad = { l: 8, r: 8, t: 20, b: 18 }
  if (!points.length) return null
  const values = points.map((p) => p.value)
  const lo = Math.min(...values), hi = Math.max(...values)
  const t = points.map((p) => Date.parse(p.date))
  const t0 = Math.min(...t), t1 = Math.max(...t)
  const x = (i: number) => (t1 === t0 ? (points.length === 1 ? W / 2 : pad.l + (i * (W - pad.l - pad.r)) / (points.length - 1)) : pad.l + ((t[i] - t0) / (t1 - t0)) * (W - pad.l - pad.r))
  const y = (v: number) => (hi === lo ? H / 2 : H - pad.b - ((v - lo) / (hi - lo)) * (H - pad.t - pad.b))
  const last = points.length - 1
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: від ${points[0].value} до ${points[last].value} ${unit}`}>
      <polyline points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')} />
      {points.map((p, i) => <circle key={i} cx={x(i)} cy={y(p.value)} r={i === last ? 4.5 : 3} />)}
      <text x={Math.min(W - 4, Math.max(14, x(last)))} y={y(points[last].value) - 9} textAnchor="end" className="v">{points[last].value} {unit}</text>
      <text x={pad.l} y={H - 4}>{fmtShort(points[0].date)}</text>
      {last > 0 && <text x={W - pad.r} y={H - 4} textAnchor="end">{fmtShort(points[last].date)}</text>}
    </svg>
  )
}
