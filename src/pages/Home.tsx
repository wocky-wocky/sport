import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { DAY_LABEL, EXERCISES, getExercise } from '../domain/catalog.ts'
import { addDays, toDay, weekStart } from '../domain/dates.ts'
import { CONFIG } from '../domain/config.ts'
import { buildPlan, nextTest } from '../engine/planner.ts'
import { nextWorkout, weekView } from '../engine/schedule.ts'
import { plannedSets } from '../workout/machine.ts'
import { isComplete } from '../domain/sides.ts'
import { reminders } from '../app/ops.ts'
import { discardWorkout, dispatch, startWorkout } from '../app/workoutController.ts'
import { SYNC, useData, useSync } from '../app/store.ts'
import { syncText } from '../ui/sync.ts'
import { unlockAudio } from '../services/audio.ts'
import { isUsableBand } from '../domain/load.ts'
import { bandOf, count, EXS, fmtRelative, minutes, SETS, testTitle, WORKOUTS } from '../ui/format.ts'
import { Row, Swatch } from '../ui/components/common.tsx'
import { IconAlert, IconCheck, IconDownload, IconPlay, IconTarget } from '../ui/icons.tsx'

const WD = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']
const STATUS = { done: 'виконано', missed: 'пропущено', planned: 'заплановано', rest: 'відпочинок' }

function SyncLine() {
  const s = useSync()
  return <Link to="/settings" className={`syncline ${s.status}`} role="status">{syncText(s)}</Link>
}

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
  const calibrated = EXERCISES.filter((e) => data.exercises[e.id] && !data.exercises[e.id]!.needsRecalibration).length
  const paused = EXERCISES.filter((e) => data.exercises[e.id]?.painHold)
  const toCalibrate = EXERCISES.filter((e) => !data.exercises[e.id] || data.exercises[e.id]!.needsRecalibration)
  const missing = plan.excluded.filter((x) => x.code !== 'PAIN_PAUSED').map((x) => x.exerciseId)
  const test = nextTest(data, today)
  const remind = reminders(data, today)
  const active = data.active
  const [confirmDrop, setConfirmDrop] = useState(false)

  const start = (mode: 'full' | 'short') => { if (startWorkout(next.type, mode)) nav('/workout') }
  const bandIds = [...new Set(plan.items.flatMap((i) => (i.load.bandId ? [i.load.bandId] : [])))]
  const bodyweightToo = plan.items.some((i) => !i.load.bandId)
  const noBands = !data.bands.some(isUsableBand)

  let hero
  if (active) {
    const stale = Date.now() - (active.pausedAt ?? active.lastTickAt) > CONFIG.timing.interruptedStaleHours * 3600000
    hero = (
      <section className="hero" aria-label="Перерване тренування">
        <p className="t-label">Тренування перервано</p>
        <h2 className="t-display">{DAY_LABEL[active.plan.type]}</h2>
        <p className="hero-meta">Виконано {active.results.filter(isComplete).length} з {plannedSets(active.plan)} підходів{stale ? '. Минуло багато часу — можна завершити й зберегти виконане.' : ''}</p>
        <button className="btn lime full xl" onClick={() => { unlockAudio(); dispatch({ type: 'CONTINUE' }); nav('/workout') }}><IconPlay />Продовжити тренування</button>
        <div className="row" style={{ marginTop: 'var(--s3)' }}>
          <button className="btn ghost grow" onClick={() => dispatch({ type: 'FINISH' })}>Завершити й зберегти</button>
          <button className="btn ghost" onClick={() => (confirmDrop ? discardWorkout() : setConfirmDrop(true))}>{confirmDrop ? 'Точно видалити?' : 'Видалити'}</button>
        </div>
      </section>
    )
  } else if (!plan.items.length) {
    const first = missing[0]
    const onlyPain = !first && plan.excluded.length > 0
    hero = (
      <section className="hero" aria-label="Калібрування">
        <p className="t-label">{next.todayStatus === 'done' ? `Сьогодні виконано. Далі — ${DAY_LABEL[next.type].toLowerCase()}` : calibrated ? DAY_LABEL[next.type] : 'Перший крок'}</p>
        <h2 className="t-display">{onlyPain ? 'Вправи на паузі' : calibrated ? 'Потрібне калібрування' : 'Визначимо твій рівень'}</h2>
        <p className="hero-meta">
          {onlyPain ? 'Усі вправи цієї групи призупинені через біль. Поверни вправу, лише коли будеш готовий.'
            : `Відкалібровано ${calibrated} з ${EXERCISES.length}. Можна по кілька вправ — решту іншого дня.`}
          {!onlyPain && noBands && ' Немає доступної резинки; вправи з власною вагою доступні й без неї.'}
        </p>
        {onlyPain ? <button className="btn lime full xl" onClick={() => nav(`/exercise/${plan.excluded[0].exerciseId}`)}>Переглянути</button>
          : noBands
            ? <>
                <button className="btn lime full xl" onClick={() => nav('/bands')}>Налаштування обладнання</button>
                <button className="btn text full" style={{ marginTop: 'var(--s2)' }} onClick={() => nav('/calibrate')}>Калібрувати без резинок</button>
              </>
            : <button className="btn lime full xl" onClick={() => nav(calibrated ? `/calibrate/${first}` : '/calibrate')}><IconTarget />{calibrated && first ? `Далі: ${getExercise(first).name}` : 'Почати калібрування'}</button>}
      </section>
    )
  } else {
    const when = next.todayStatus === 'done' ? `Сьогодні виконано · наступне ${fmtRelative(next.date)}`
      : next.todayStatus === 'rest' ? `Сьогодні відпочинок · за графіком ${fmtRelative(next.date)}`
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
        <button className="btn lime full xl" onClick={() => start('full')}><IconPlay />{next.todayStatus === 'train' ? 'Почати тренування' : 'Тренуватися зараз'}</button>
        {short.estimatedSec > 0 && short.estimatedSec < plan.estimatedSec - 180 && (
          <button className="btn text full" style={{ marginTop: 'var(--s1)' }} onClick={() => start('short')}>Мало часу: скорочене ≈{minutes(short.estimatedSec)} хв</button>
        )}
      </section>
    )
  }

  const soon = test && (test.kind !== 'monthly' || test.date <= addDays(today, 7))
  return (
    <div className="page home">
      <header className="head">
        <div className="t-label grow">{new Date().toLocaleDateString('uk-UA', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
      </header>

      {SYNC && <SyncLine />}
      {hero}

      <section className="card week" aria-label={`Цей тиждень: ${count(done.length, WORKOUTS)}`}>
        <div role="list" className="week-days">
          {week.map((d) => {
            const wd = WD[new Date(d.date + 'T12:00').getDay()]
            return (
              <div key={d.date} role="listitem" className={`day ${d.status} ${d.isToday ? 'today' : ''}`}
                aria-label={`${wd}: ${STATUS[d.status]}${d.type ? `, ${DAY_LABEL[d.type].toLowerCase()}` : ''}`}>
                <span>{wd}</span>
                <span className="dot">{d.status === 'done' ? <IconCheck size={16} /> : d.type ? (d.type === 'upper' ? 'В' : 'Н') : d.status === 'missed' ? '–' : ''}</span>
              </div>
            )
          })}
        </div>
      </section>

      <div className="card flush list" style={{ marginTop: 'var(--s3)' }}>
        {paused.length > 0 && (
          <Row to={`/exercise/${paused[0].id}`} icon={<span className="tile warn-tile"><IconAlert size={20} /></span>}
            title={`На паузі через біль: ${count(paused.length, EXS)}`} sub={paused.map((e) => e.name).join(', ')} />
        )}
        {!active && toCalibrate.length > 0 && plan.items.length > 0 && (
          <Row to={`/calibrate/${(toCalibrate.find((e) => e.day === next.type) ?? toCalibrate[0]).id}`} icon={<span className="tile"><IconTarget size={20} /></span>}
            title={`Калібрування: ${calibrated} з ${EXERCISES.length}`} sub="Продовжити, коли зручно" />
        )}
        {soon && test && (
          <Row to={`/exercise/${test.exerciseId}`} icon={<span className="tile"><IconTarget size={20} /></span>}
            title={testTitle(test.kind, test.load, data.exercises[test.exerciseId]?.load)}
            sub={`${test.date <= today ? 'Вже час' : fmtRelative(test.date)} · ${getExercise(test.exerciseId).name}`} />
        )}
        {remind.backup && !SYNC && <Row to="/settings#backup" icon={<span className="tile"><IconDownload size={20} /></span>} title="Зроби резервну копію" />}
      </div>
    </div>
  )
}
