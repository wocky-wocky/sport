import { Link, useNavigate, useParams } from 'react-router-dom'
import { GROUP_LABEL, bandLabel, byId, EXERCISES } from '../data/exercises'
import Exercise3DOrVideo from '../viewer3d/Exercise3DOrVideo'
import { fmtDate, useStore } from '../store'
import { IconBack, IconNext, IconTarget } from '../ui/icons'

/** Одна вправа: анімація, техніка, ваш максимум. Без зайвого. */
export default function ExerciseDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const s = useStore()
  if (!EXERCISES.some((e) => e.id === id)) { nav('/library', { replace: true }); return null }
  const ex = byId(id!)
  const max = s.maxes[ex.id]

  return (
    <div className="page">
      <div className="row" style={{ marginBottom: 'var(--s4)' }}>
        <button className="icon-btn" onClick={() => (history.length > 1 ? nav(-1) : nav('/library'))} aria-label="Назад"><IconBack size={22} /></button>
        <span className="t-label">{GROUP_LABEL[ex.group]}</span>
      </div>
      <h1 className="t-display" style={{ fontSize: 30, marginBottom: 'var(--s4)' }}>{ex.name}</h1>

      <Exercise3DOrVideo id={ex.id} />

      <section className="section">
        <h2 className="t-title" style={{ marginBottom: 'var(--s2)' }}>Як виконувати</h2>
        <p className="t-body" style={{ margin: 0, color: 'var(--text-2)' }}>{ex.how}</p>
        <div className="chips" style={{ marginTop: 'var(--s3)' }}>{ex.muscles.map((m) => <span key={m} className="chip">{m}</span>)}</div>
      </section>

      <Link to={`/test?ex=${ex.id}`} className="card row" style={{ marginTop: 'var(--s5)', textDecoration: 'none', color: 'inherit' }}>
        <span className="tile soft"><IconTarget size={22} /></span>
        <span className="grow">
          <span className="item-title" style={{ display: 'block' }}>{max ? `Ваш максимум: ${max.value}${ex.metric === 'seconds' ? ' с' : ''}` : 'Максимум ще не визначено'}</span>
          <span className="item-sub" style={{ display: 'block' }}>{max ? `${ex.band ? bandLabel(max.band) + ' · ' : ''}${fmtDate(max.date)}` : 'Від нього рахується ціль на тренування'}</span>
        </span>
        <span className="link">{max ? 'Оновити' : 'Визначити'}</span><IconNext size={18} />
      </Link>
    </div>
  )
}
