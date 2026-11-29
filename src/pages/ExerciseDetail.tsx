import { Link, Navigate, useParams } from 'react-router-dom'
import { findExercise, MUSCLE_LABEL } from '../domain/catalog.ts'
import { exerciseSeries } from '../engine/stats.ts'
import { testDueDate } from '../engine/planner.ts'
import { useData } from '../app/store.ts'
import ExerciseMedia from '../media/ExerciseMedia.tsx'
import { fmtDate, fmtShort, fmtValue, loadLabel } from '../ui/format.ts'
import { Header, LoadTag, Row, Section } from '../ui/components/common.tsx'

export default function ExerciseDetail() {
  const { id } = useParams()
  const data = useData()
  const ex = findExercise(id)
  if (!ex) return <Navigate to="/exercises" replace />
  const s = data.exercises[ex.id]
  const series = exerciseSeries(data, ex.id)
  const calibrations = data.calibrations.filter((c) => c.exerciseId === ex.id).reverse()
  const decision = [...data.decisions].reverse().find((d) => d.exerciseId === ex.id)

  return (
    <div className="page">
      <Header title={ex.name} back="/exercises" />
      <ExerciseMedia ex={ex} variantId={s?.load.variantId} />

      <Section title="Поточне навантаження">
        {s ? (
          <div className="card stack">
            <LoadTag data={data} ex={ex} load={s.load} />
            <p className="t-body num">Цілі: {s.targets.map((t) => fmtValue(t, ex.metric)).join(' / ')}</p>
            <p className="t-cap">Контрольний тест: {s.pendingTest ? 'у найближчому тренуванні' : fmtDate(testDueDate(s))}</p>
            {decision && <p className="why">{decision.text}</p>}
          </div>
        ) : <p className="t-body muted">Ще не відкалібровано — персональних цілей немає.</p>}
        <Link to={`/calibrate/${ex.id}`} className={`btn full ${s ? 'ghost' : 'lime'}`} style={{ marginTop: 'var(--s3)' }}>{s ? 'Повторити калібрування' : 'Відкалібрувати'}</Link>
      </Section>

      <Section title="Техніка">
        <ol className="steps">{ex.technique.map((t) => <li key={t}>{t}</li>)}</ol>
        {ex.safety.map((t) => <p key={t} className="callout">{t}</p>)}
      </Section>

      <Section title="М’язи">
        <p className="t-label">Основні</p>
        <div className="chips">{ex.primary.map((m) => <span key={m} className="chip muscle">{MUSCLE_LABEL[m]}</span>)}</div>
        {ex.secondary.length > 0 && <><p className="t-label" style={{ marginTop: 'var(--s3)' }}>Допоміжні</p>
          <div className="chips">{ex.secondary.map((m) => <span key={m} className="chip">{MUSCLE_LABEL[m]}</span>)}</div></>}
        <p className="t-cap" style={{ marginTop: 'var(--s3)' }}>{ex.equipment}. Діапазон {ex.range[0]}–{ex.range[1]}{ex.metric === 'seconds' ? ' с' : ' повторень'}, {ex.sets} підходи, відпочинок ≈{ex.restSec} с.</p>
      </Section>

      {series.length > 0 && (
        <Section title="Мої результати" action={<Link to="/progress?tab=exercises" className="link">Графіки</Link>}>
          <div className="card flush list">
            {series.map((r) => <Row key={r.key} title={loadLabel(data, ex, r.load)} sub={fmtShort(r.bestDate)} right={<span className="chip lime num">{fmtValue(r.best, ex.metric)}</span>} />)}
          </div>
        </Section>
      )}

      {calibrations.length > 0 && (
        <Section title="Історія калібрування">
          <div className="card flush list">
            {calibrations.map((c) => (
              <Row key={c.id} title={`${fmtValue(c.value, c.metric)} · ${{ max: 'максимум', submax: 'із запасом', monthly: 'контрольний', heavier: 'тест важчого' }[c.testType]}`}
                sub={`${fmtDate(c.date)} · ${loadLabel(data, ex, c.load)}${c.technique === 'degraded' ? ' · техніка порушена' : ''}${c.notes ? ` · ${c.notes}` : ''}`} />
            ))}
          </div>
        </Section>
      )}
    </div>
  )
}
