import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { GROUP_LABEL } from '../data/exercises'
import { DAY_PLANS, buildPlan, planMinutes, today, todaysPlanIndex, useStore, weekStrip } from '../store'
import { IconCheck, IconNext, IconPlay, IconTarget } from '../ui/icons'

export default function Home() {
  const s = useStore()
  const nav = useNavigate()
  const [pick, setPick] = useState(todaysPlanIndex)
  const day = DAY_PLANS[pick]
  const plan = buildPlan(day.groups, s.maxes)
  const untested = plan.filter((p) => p.untested).length
  const doneToday = s.sessions.some((x) => x.date === today() && x.plan === day.id)
  const week = weekStrip(s)

  return (
    <div className="page">
      <header className="head">
        <div>
          <div className="t-label">{new Date().toLocaleDateString('uk-UA', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          <h1 className="t-display" style={{ marginTop: 'var(--s2)' }}>Привіт, {s.profile.name}</h1>
        </div>
      </header>

      <div className="seg" role="tablist" aria-label="День програми">
        {DAY_PLANS.map((d, i) => (
          <button key={d.id} role="tab" aria-selected={pick === i} className={pick === i ? 'on' : ''} onClick={() => setPick(i)}>{d.short}</button>
        ))}
      </div>

      <section className="hero" style={{ marginTop: 'var(--s4)' }} aria-label="Тренування">
        <div className="chips" style={{ marginBottom: 'var(--s4)' }}>
          {day.groups.map((g) => <span key={g} className="chip dark">{GROUP_LABEL[g]}</span>)}
        </div>
        <h2 className="t-display">{day.label}</h2>
        <p className="hero-meta">
          {doneToday ? 'Сьогодні виконано' : `${plan.length} вправ · ${plan.reduce((a, p) => a + p.sets, 0)} підходів · ~${planMinutes(plan)} хв`}
        </p>
        <button className="btn lime full" onClick={() => nav(`/session?day=${pick}`)}>
          {doneToday ? <IconCheck size={20} /> : <IconPlay size={20} />}
          {doneToday ? 'Ще раз' : 'Почати тренування'}
        </button>
      </section>

      {untested > 0 && (
        <Link to="/test" className="card row" style={{ marginTop: 'var(--s3)', textDecoration: 'none', color: 'inherit' }}>
          <span className="tile soft"><IconTarget size={22} /></span>
          <span className="grow">
            <span className="item-title" style={{ display: 'block' }}>Визначте свій рівень</span>
            <span className="item-sub" style={{ display: 'block' }}>{untested} {untested === 1 ? 'вправа' : 'вправ'} без тесту: цілі поки приблизні</span>
          </span>
          <IconNext size={20} />
        </Link>
      )}

      <section className="section">
        <div className="section-title"><h2 className="t-title">План</h2></div>
        <div className="card flush list">
          {plan.map((p, i) => (
            <Link key={p.ex.id} to={`/exercise/${p.ex.id}`} className="item">
              <span className="tile num">{i + 1}</span>
              <span className="grow">
                <span className="item-title" style={{ display: 'block' }}>{p.ex.name}</span>
                <span className="item-sub num" style={{ display: 'block' }}>{p.sets} × {p.reps}{p.ex.metric === 'seconds' ? ' с' : ''}{p.untested ? ' · без тесту' : ''}</span>
              </span>
              <IconNext size={18} />
            </Link>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="section-title"><h2 className="t-title">Тиждень</h2></div>
        <div className="card week" role="list">
          {week.map((d) => (
            <div key={d.date} role="listitem" className={`day ${d.isToday ? 'today' : ''}`} aria-label={`${d.label}${d.done ? ', було тренування' : ''}`}>
              <span className={`dot ${d.done ? 'done' : ''}`}>{d.done ? <IconCheck size={16} /> : null}</span>{d.label}
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
