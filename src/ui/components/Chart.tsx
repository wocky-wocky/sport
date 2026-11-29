import type { Day } from '../../domain/types.ts'
import { fmtShort } from '../format.ts'

/** Лінія значень у часі, читабельна на телефоні: підписані межі, останнє значення й крайні дати. */
export default function Chart({ points, unit, label }: { points: { date: Day; value: number; valid?: boolean }[]; unit: string; label: string }) {
  const W = 320, H = 150, pad = { l: 34, r: 12, t: 14, b: 24 }
  if (!points.length) return null
  const values = points.map((p) => p.value)
  const min = Math.min(...values), max = Math.max(...values)
  // однакові значення не повинні виглядати як стрибки
  const spread = Math.max(max - min, Math.max(2, Math.round(max * 0.1)))
  const lo = Math.max(0, min - Math.ceil((spread - (max - min)) / 2)), hi = Math.max(max, lo + spread)
  const t = points.map((p) => Date.parse(p.date))
  const t0 = Math.min(...t), t1 = Math.max(...t)
  const inner = W - pad.l - pad.r
  const x = (i: number) => (t1 === t0 ? pad.l + inner / 2 : pad.l + 4 + ((t[i] - t0) / (t1 - t0)) * (inner - 8))
  const y = (v: number) => H - pad.b - ((v - lo) / (hi - lo || 1)) * (H - pad.t - pad.b)
  const last = points.length - 1
  const u = unit ? ` ${unit}` : ''
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${points.length} значень, останнє ${points[last].value}${u}, найбільше ${max}${u}`}>
      {[...new Set([lo, Math.round((lo + hi) / 2), hi])].map((v) => (
        <g key={v}><line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} /><text x={pad.l - 6} y={y(v) + 4} textAnchor="end">{v}</text></g>
      ))}
      {points.length > 1 && <polyline points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')} />}
      {points.map((p, i) => <circle key={i} className={p.valid === false ? 'invalid' : ''} cx={x(i)} cy={y(p.value)} r={i === last ? 5 : 3.5} />)}
      <text x={pad.l} y={H - 6}>{fmtShort(points[0].date)}</text>
      {last > 0 && <text x={W - pad.r} y={H - 6} textAnchor="end">{fmtShort(points[last].date)}</text>}
    </svg>
  )
}
