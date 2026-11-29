import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { DAY_LABEL, exercisesFor, getExercise } from '../domain/catalog.ts'
import { toDay, weekStart } from '../domain/dates.ts'
import { CONFIG } from '../domain/config.ts'
import { buildPlan, nextTest } from '../engine/planner.ts'
import { nextWorkout, weekView } from '../engine/schedule.ts'
import { plannedSets } from '../workout/machine.ts'
import { reminders } from '../app/ops.ts'
import { discardWorkout, dispatch, startWorkout } from '../app/workoutController.ts'
import { useData } from '../app/store.ts'
import { unlockAudio } from '../services/audio.ts'
import { bandOf, count, EXS, fmtRelative, fmtShort, minutes, SETS, WORKOUTS } from '../ui/format.ts'
import { Row, Section, Swatch } from '../ui/components/common.tsx'
import { IconCheck, IconPlay, IconTarget, IconDownload } from '../ui/icons.tsx'

const WD = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']

export default function Home() {
  const data = useData()
  const nav = useNavigate()
  const today = toDay()
  const next = nextWorkout(data, today)
  const planDate = next.todayStatus === 'rest' ? next.date : today
  const plan = buildPlan(data, next.type, 'full', planDate)
  const short = buildPlan(data, next.type, 'short', planDate)
  const week = weekView(data, today)
  const done = data.history.filter((h) => h.type !== 'legacy' && h.date >= weekStart(today))
  const calibrated = Object.keys(data.exercises).length
  const missing = plan.excluded.map((x) => x.exerciseId)
  const test = nextTest(data)
  const remind = reminders(data, today)
  const active = data.active
  const [confirmDrop, setConfirmDrop] = useState(false)

  const start = (mode: 'full' | 'short') => { if (startWorkout(next.type, mode)) nav('/workout') }
  const bandIds = [...new Set(plan.items.flatMap((i) => (i.load.bandId ? [i.load.bandId] : [])))]
  const bodyweightToo = plan.items.some((i) => !i.load.bandId)

  let hero
  if (active) {
    const stale = Date.now() - (active.pausedAt ?? active.lastTickAt) > CONFIG.timing.interruptedStaleHours * 3600000
    hero = (
      <section className="hero" aria-label="Перерване тренування">
        <p className="t-label">Тренування перервано</p>
        <h2 className="t-display">{DAY_LABEL[active.plan.type]}</h2>
        <p className="hero-meta">Виконано {active.results.length} з {plannedSets(active.plan)} підходів{stale ? '. Минуло багато часу — можна завершити й зберегти виконане.' : ''}</p>
        <button className="btn lime full xl" onClick={() => { unlockAudio(); dispatch({ type: 'CONTINUE' }); nav('/workout') }}><IconPlay />Продовжити тренування</button>
        <div className="row" style={{ marginTop: 'var(--s3)' }}>
          <button className="btn ghost grow" onClick={() => dispatch({ type: 'FINISH' })}>Завершити й зберегти</button>
          <button className="btn ghost" onClick={() => (confirmDrop ? discardWorkout() : setConfirmDrop(true))}>{confirmDrop ? 'Точно видалити?' : 'Видалити'}</button>
        </div>
      </section>
    )
  } else if (!plan.items.length) {
    const first = missing[0] ?? exercisesFor(next.type)[0].id
    hero = (
      <section className="hero" aria-label="Калібрування">
        <p className="t-label">{next.todayStatus === 'done' ? `Сьогодні виконано. Далі — ${DAY_LABEL[next.type].toLowerCase()}` : calibrated ? DAY_LABEL[next.type] : 'Перший крок'}</p>
        <h2 className="t-display">{calibrated ? 'Потрібне калібрування' : 'Визначимо твій рівень'}</h2>
        <p className="hero-meta">
          Програма рахується з твоїх результатів. Можна калібрувати по кілька вправ і повернутись пізніше.
          {!data.bands.length && ' Спершу додай свої резинки; вправи з власною вагою доступні й без них.'}
        </p>
        {!data.bands.length
          ? <>
              <button className="btn lime full xl" onClick={() => nav('/bands/new')}>Додати резинку</button>
              <button className="btn ghost full" style={{ marginTop: 'var(--s3)' }} onClick={() => nav('/calibrate')}>Калібрувати без резинок</button>
            </>
          : <button className="btn lime full xl" onClick={() => nav(calibrated ? `/calibrate/${first}` : '/calibrate')}><IconTarget />{calibrated ? `Відкалібрувати: ${getExercise(first).name}` : 'Почати калібрування'}</button>}
      </section>
    )
  } else {
    const isToday = next.todayStatus === 'train'
    const when = next.todayStatus === 'done' ? `Сьогодні виконано. Наступне — ${fmtRelative(next.date)}`
      : next.todayStatus === 'rest' ? `Сьогодні відновлення. За графіком — ${fmtRelative(next.date)}`
      : next.kind === 'carry-over' ? 'Перенесено з пропущеного дня' : 'Сьогодні за графіком'
    hero = (
      <section className="hero" aria-label="Наступне тренування">
        <p className="t-label">{when}</p>
        <h2 className="t-display">{DAY_LABEL[next.type]}</h2>
        <p className="hero-meta num">≈{minutes(plan.estimatedSec)} хв · {count(plan.items.length, EXS)} · {count(plannedSets(plan), SETS)}</p>
        <div className="bandlist" aria-label="Що підготувати">
          {bandIds.map((id) => <span key={id} className="chip"><Swatch color={bandOf(data, id)?.color ?? null} />{bandOf(data, id)?.name}</span>)}
          {bodyweightToo && <span className="chip">Власна вага</span>}
        </div>
        <button className={`btn full xl ${isToday ? 'lime' : 'outline'}`} onClick={() => start('full')}><IconPlay />{isToday ? 'Почати тренування' : 'Тренуватися зараз'}</button>
        {short.estimatedSec > 0 && short.estimatedSec < plan.estimatedSec - 180 && (
          <button className="btn ghost full" style={{ marginTop: 'var(--s3)' }} onClick={() => start('short')}>Мало часу: ≈{minutes(short.estimatedSec)} хв</button>
        )}
      </section>
    )
  }

  return (
    <div className="page">
      <header className="head">
        <div className="grow">
          <div className="t-label">{new Date().toLocaleDateString('uk-UA', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          <h1 className="t-title" style={{ marginTop: 'var(--s2)' }}>Sport</h1>
        </div>
      </header>

      {hero}

      <Section title="Тиждень" action={<span className="t-cap num">{count(done.length, WORKOUTS)}</span>}>
        <div className="card week" role="list">
          {week.map((d) => (
            <div key={d.date} role="listitem" className={`day ${d.status} ${d.isToday ? 'today' : ''}`}
              aria-label={`${WD[new Date(d.date + 'T12:00').getDay()]}: ${{ done: 'виконано', missed: 'пропущено', planned: 'заплановано', rest: 'відпочинок' }[d.status]}`}>
              <span>{WD[new Date(d.date + 'T12:00').getDay()]}</span>
              <span className="dot">{d.status === 'done' ? <IconCheck size={18} /> : d.type ? (d.type === 'upper' ? 'В' : 'Н') : d.status === 'missed' ? '–' : ''}</span>
            </div>
          ))}
        </div>
        <p className="t-cap" style={{ marginTop: 'var(--s2)' }}>В — верх тіла, Н — низ тіла.</p>
      </Section>

      <div className="card flush list" style={{ marginTop: 'var(--s4)' }}>
        {missing.length > 0 && plan.items.length > 0 && !active && (
          <Row to={`/calibrate/${missing[0]}`} icon={<span className="tile"><IconTarget size={22} /></span>}
            title={`Без калібрування: ${count(missing.length, EXS)}`} sub={missing.map((id) => getExercise(id).name).join(', ')} />
        )}
        {test && (
          <Row to={`/exercise/${test.exerciseId}`} icon={<span className="tile"><IconTarget size={22} /></span>}
            title={`Контрольний тест: ${getExercise(test.exerciseId).name}`}
            sub={test.pending ? 'у найближчому тренуванні цієї групи' : test.date <= today ? 'вже час' : fmtShort(test.date)} />
        )}
        {remind.backup && <Row to="/settings#backup" icon={<span className="tile"><IconDownload size={22} /></span>} title="Зроби резервну копію" sub="Дані є лише в цьому браузері" />}
      </div>
      {!data.bands.length && calibrated > 0 && <p className="t-cap" style={{ marginTop: 'var(--s3)' }}><Link to="/bands/new" className="link">Додати резинку</Link></p>}
    </div>
  )
}
