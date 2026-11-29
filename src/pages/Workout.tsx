/** Повноекранний режим тренування: застосунок веде, користувач виконує. */
import { useState, type ReactNode } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import type { ActiveWorkout, AppData, ExerciseFeedback, Load } from '../domain/types.ts'
import { getExercise } from '../domain/catalog.ts'
import { loadKey } from '../domain/load.ts'
import { comparableMaxes, exclusionOf } from '../engine/calibration.ts'
import { currentItem, elapsedSec, equipmentChange, isTimed, plannedSets, remainingSec, setKey, setsIn, targetOf } from '../workout/machine.ts'
import { discardWorkout, dispatch, postponeCurrentTest, useWorkoutClock } from '../app/workoutController.ts'
import { useData } from '../app/store.ts'
import { useWakeLock } from '../services/wakeLock.ts'
import { audioReady, audioSupported, unlockAudio } from '../services/audio.ts'
import ExerciseMedia from '../media/ExerciseMedia.tsx'
import { fmtClock, fmtShort, fmtValue, loadLabel, testTitle } from '../ui/format.ts'
import { LoadTag, Stepper, useArm } from '../ui/components/common.tsx'
import { IconAlert, IconCheck, IconClose, IconNext, IconPause, IconPlay } from '../ui/icons.tsx'

const WARMUP = {
  upper: ['Крокування на місці з рухами рук — 1 хв', 'Кола плечима й руками — 1 хв', 'Віджимання від стіни — 10 разів', 'Легкі розведення рук і тяги без резинки — 1 хв'],
  lower: ['Крокування на місці з високими колінами — 1 хв', 'Кола тазом і колінами — 1 хв', 'Неглибокі присідання — 10 разів', 'Нахили з прямою спиною та підйоми на носки — 1 хв'],
}
const RING = 2 * Math.PI * 100

/** Попереднє тренування і калібрування — окремо, лише для того самого навантаження. */
function references(data: AppData, w: ActiveWorkout) {
  const item = currentItem(w)
  const same = (l: Load) => loadKey(l) === loadKey(item.load)
  let workout: { value: number; date: string } | null = null
  for (let i = data.history.length - 1; i >= 0 && !workout; i--) {
    const sets = data.history[i].sets.filter((s) => s.kind === 'work' && s.exerciseId === item.exerciseId && same(s.load))
    const s = sets.find((x) => x.setIndex === w.setIndex) ?? sets[sets.length - 1]
    if (s) workout = { value: s.value, date: data.history[i].date }
  }
  const tests = data.calibrations.filter((c) => c.exerciseId === item.exerciseId && same(c.load) && !exclusionOf(data, c))
  const calibration = tests[tests.length - 1] ?? null
  const controlMax = comparableMaxes(data, item.exerciseId, loadKey(item.load)).reduce<(typeof tests)[number] | null>((a, c) => (!a || c.value > a.value ? c : a), null)
  return { workout, calibration, controlMax }
}

function References({ data, w }: { data: AppData; w: ActiveWorkout }) {
  const item = currentItem(w), ex = getExercise(item.exerciseId)
  const r = references(data, w)
  if (item.kind === 'test') {
    return <p className="refs num">{r.controlMax ? `Довідка — попередній контрольний максимум: ${fmtValue(r.controlMax.value, ex.metric)} (${fmtShort(r.controlMax.date)})` : 'З цим навантаженням контрольного результату ще не було'}</p>
  }
  return (
    <p className="refs num">
      {r.workout ? `Минуле тренування: ${fmtValue(r.workout.value, ex.metric)} (${fmtShort(r.workout.date)})` : 'Тренувань із цим навантаженням ще не було'}
      {!r.workout && r.calibration ? ` · калібрування: ${fmtValue(r.calibration.value, ex.metric)}` : ''}
    </p>
  )
}

export default function Workout() {
  const data = useData()
  const nav = useNavigate()
  const w = data.active
  const running = !!w && w.phase !== 'completed'
  const now = useWorkoutClock(running)
  useWakeLock(data.settings.wakeLock && running && w!.phase !== 'interrupted')
  const [menu, setMenu] = useState(false)
  const [drop, setDrop] = useState(false)

  if (!w) {
    const last = data.history[data.history.length - 1]
    // щойно завершене тренування → підсумок
    const saved = last && [...data.decisions].reverse().find((d) => d.workoutId === last.id)
    const fresh = saved && Date.now() - Date.parse(saved.at) < 60000
    return <Navigate to={fresh ? `/summary/${last.id}` : '/'} replace />
  }

  const total = plannedSets(w.plan)
  const openMenu = () => { setDrop(false); setMenu(true); if (w.phase !== 'paused' && w.phase !== 'interrupted') dispatch({ type: 'PAUSE' }) }
  const leave = () => { dispatch({ type: 'INTERRUPT' }); nav('/', { replace: true }) }

  return (
    <div className="session" onPointerDown={unlockAudio}>
      <div className="session-top">
        <button className="icon-btn" onClick={openMenu} aria-label="Меню тренування"><IconClose size={22} /></button>
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={w.results.length} aria-label="Прогрес тренування">
          <i style={{ width: `${(w.results.length / Math.max(1, total)) * 100}%` }} />
        </div>
        <span className="t-cap num">{w.results.length}/{total}</span>
        {w.phase !== 'paused' && w.phase !== 'interrupted' && <button className="icon-btn" onClick={() => dispatch({ type: 'PAUSE' })} aria-label="Пауза"><IconPause size={22} /></button>}
      </div>

      {data.settings.sound && audioSupported() && !audioReady() && w.phase !== 'interrupted' && <p className="audiohint" role="status">Звук вимкнено браузером — торкнись екрана</p>}

      <Screen data={data} w={w} now={now} />

      {(menu || w.phase === 'paused' || w.phase === 'interrupted') && (
        <div className="sheet-back">
          <div className="sheet" role="dialog" aria-label="Пауза">
            <h2 className="t-title">{w.phase === 'interrupted' ? 'Тренування перервано' : menu ? 'Тренування' : 'Пауза'}</h2>
            <button className="btn lime full xl" autoFocus onClick={() => { unlockAudio(); setMenu(false); dispatch({ type: w.phase === 'interrupted' ? 'CONTINUE' : 'RESUME' }) }}><IconPlay />Продовжити</button>
            {(menu || w.phase === 'interrupted') && (
              <>
                {w.phase !== 'interrupted' && <button className="btn ghost full" onClick={leave}>Вийти, продовжу пізніше</button>}
                <button className="btn ghost full" onClick={() => { dispatch({ type: 'FINISH' }); setMenu(false) }}>Завершити й зберегти виконане</button>
                <button className="btn text full" onClick={() => { if (!drop) return setDrop(true); discardWorkout(); nav('/', { replace: true }) }}>{drop ? 'Точно видалити без збереження?' : 'Видалити тренування'}</button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Screen({ data, w, now }: { data: AppData; w: ActiveWorkout; now: number }) {
  const halted = w.phase === 'paused' || w.phase === 'interrupted'
  const phase = halted ? w.pausedFrom! : w.phase
  if (phase === 'warmup') return <Warmup w={w} now={now} />
  if (phase === 'rest' || phase === 'transition') return <Rest key={`${phase}:${setKey(w)}`} data={data} w={w} now={now} phase={phase} />
  const item = currentItem(w)
  if (!item) return null
  if (phase === 'preparation') return <Preparation key={setKey(w)} data={data} w={w} now={now} />
  if (phase === 'setConfirmation') return <Confirm key={setKey(w)} w={w} />
  return <ActiveSet key={setKey(w)} data={data} w={w} now={now} />
}

function Layout({ children, foot, fill }: { children: ReactNode; foot: ReactNode; fill?: boolean }) {
  const arm = useArm('layout') // кожен екран і підхід монтують новий Layout
  return (
    <>
      <div className={`session-body ${fill ? 'fill' : ''}`}>{children}</div>
      <div className="session-foot" onClickCapture={arm}>{foot}</div>
    </>
  )
}

function Warmup({ w, now }: { w: ActiveWorkout; now: number }) {
  const left = remainingSec(w, now)
  return (
    <Layout foot={<button className="btn lime full xl" onClick={() => dispatch({ type: 'WARMUP_DONE' })}><IconCheck />Розминку завершено</button>}>
      <p className="t-label center">Розминка</p>
      <div className="bigtime" role="timer">{left == null ? '—' : fmtClock(left)}</div>
      <ul className="steps">{WARMUP[w.plan.type].map((t) => <li key={t}>{t}</li>)}</ul>
      <p className="t-cap">Рухайся легко. Якщо щось болить — не починай тренування.</p>
    </Layout>
  )
}

/** Припинити вправу: біль — негайно, без підтверджень; пропуск — звичайна дія. */
function ExerciseExit({ w }: { w: ActiveWorkout }) {
  const exerciseId = currentItem(w).exerciseId
  return (
    <div className="exit-row">
      <button className="btn text danger" onClick={() => dispatch({ type: 'SKIP_EXERCISE', exerciseId, pain: true })}><IconAlert size={18} />Болить — зупинити</button>
      <button className="btn text" onClick={() => dispatch({ type: 'SKIP_EXERCISE', exerciseId, pain: false })}>Пропустити вправу<IconNext size={18} /></button>
    </div>
  )
}

function Preparation({ data, w, now }: { data: AppData; w: ActiveWorkout; now: number }) {
  const item = currentItem(w), ex = getExercise(item.exerciseId)
  const left = remainingSec(w, now)
  const test = item.kind === 'test'
  const change = w.setIndex === 0 && equipmentChange(w)
  const title = test ? testTitle(item.testType!, item.load, data.exercises[ex.id]?.load) : null
  return (
    <Layout fill foot={
      <>
        <button className="btn lime full xl" onClick={() => dispatch({ type: 'READY' })}>
          <IconPlay />{left != null ? `Почати зараз · ${left}` : test ? 'Почати тест' : 'Готовий'}
        </button>
        {test && w.setIndex === 0 && <button className="btn ghost full" style={{ marginTop: 'var(--s2)' }} onClick={postponeCurrentTest}>Перенести тест</button>}
        <ExerciseExit w={w} />
      </>
    }>
      <p className="t-label">{title ?? `Вправа ${w.itemIndex + 1} з ${w.plan.items.length}`}</p>
      <h1 className="ex-title">{ex.name}</h1>
      <div className="stage"><ExerciseMedia ex={ex} load={item.load} compact /></div>
      <div className={`equip ${change ? 'changed' : ''}`}>
        {change && <p className="t-label">{item.load.bandId ? 'Приготуй' : 'Без резинки'}</p>}
        <LoadTag data={data} ex={ex} load={item.load} big />
      </div>
      {test
        ? <p className="callout">{ex.metric === 'seconds' ? 'Коротке розминкове утримання, хвилина відпочинку — і тримай позу, поки вона правильна.' : '3–5 легких розминкових повторень, хвилина відпочинку — і стільки повторень із чистою технікою, скільки можеш.'} Без болю та примусу. Результат введеш сам.</p>
        : <p className="cue">{ex.cue}</p>}
      {item.reasons.filter((r) => !test && r.code !== 'ADAPTATION').map((r) => <p key={r.code} className="callout">{r.text}</p>)}
    </Layout>
  )
}

function ActiveSet({ data, w, now }: { data: AppData; w: ActiveWorkout; now: number }) {
  const item = currentItem(w), ex = getExercise(item.exerciseId)
  const target = targetOf(w)
  const timed = isTimed(item)
  // робочий підхід: за замовчуванням план; тест: порожньо, доки людина не введе фактичне
  const [value, setValue] = useState<number | null>(target)
  const key = setKey(w)
  const left = remainingSec(w, now)

  return (
    <Layout fill foot={
      <>
        {timed
          ? <button className={`btn full xl ${target == null ? 'lime' : 'outline'}`} onClick={() => dispatch({ type: 'STOP_TIMED', key })}>{target == null ? 'Стоп' : 'Завершити раніше'}</button>
          : <button className="btn lime full xl" disabled={value == null || (target == null && value < 1)} onClick={() => dispatch({ type: 'COMPLETE_SET', key, value: value! })}>
              {value == null ? 'Введи результат' : <><IconCheck />Виконано {value} — завершити</>}
            </button>}
        <ExerciseExit w={w} />
      </>
    }>
      <div className="titlerow">
        <h1 className="ex-title">{ex.name}</h1>
        <span className="setno num">{item.kind === 'test' ? 'Тест' : `Підхід ${w.setIndex + 1}/${setsIn(item)}`}</span>
      </div>
      <div className="stage"><ExerciseMedia ex={ex} load={item.load} compact /></div>
      <LoadTag data={data} ex={ex} load={item.load} />
      {timed ? (
        <div className="bigtime" role="timer">
          {target == null ? elapsedSec(w, now) : left}
          <small>{target == null ? 'секунд утримання' : `ціль ${target} с`}</small>
        </div>
      ) : (
        <div className="entry">
          <p className="target num">{target == null ? 'Скільки повторень вийшло?' : <>План: <b>{target}</b> · фактично:</>}</p>
          <Stepper value={value} onChange={setValue} unit="повторень" />
        </div>
      )}
      <References data={data} w={w} />
    </Layout>
  )
}

function Confirm({ w }: { w: ActiveWorkout }) {
  const item = currentItem(w)
  // тест і підхід, перерваний фоном, вводяться вручну
  const manual = item.kind === 'test' || w.unverified
  const [value, setValue] = useState<number | null>(manual ? null : w.confirmValue)
  return (
    <Layout foot={
      <>
        <button className="btn lime full xl" disabled={value == null || (item.kind === 'test' && value < 1)} onClick={() => dispatch({ type: 'COMPLETE_SET', key: setKey(w), value: value! })}>
          {value == null ? 'Введи результат' : <><IconCheck />Зберегти {value} с</>}
        </button>
        <button className="btn ghost full" style={{ marginTop: 'var(--s2)' }} onClick={() => dispatch({ type: 'REDO_SET' })}>Повторити підхід</button>
        <ExerciseExit w={w} />
      </>
    }>
      <h1 className="ex-title">{getExercise(item.exerciseId).name}</h1>
      {w.unverified && <p className="callout">Застосунок був у фоні, тому не знає, скільки ти утримав позу.</p>}
      <p className="target">Скільки секунд вдалось утримати?</p>
      <Stepper value={value} onChange={setValue} unit="секунд" />
      {manual && !w.unverified && w.confirmValue != null && <p className="refs num">Довідка — секундомір: {w.confirmValue} с</p>}
    </Layout>
  )
}

export function FeedbackChips({ value, onChange }: { value: ExerciseFeedback; onChange: (patch: ExerciseFeedback) => void }) {
  const chip = (on: boolean, label: string, patch: ExerciseFeedback) => (
    <button className={`chip-btn ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onChange(patch)}>{label}</button>
  )
  return (
    <div className="chips">
      {chip(value.difficulty === 'easy', 'Легко', { difficulty: value.difficulty === 'easy' ? undefined : 'easy' })}
      {chip(value.difficulty === 'ok', 'Нормально', { difficulty: value.difficulty === 'ok' ? undefined : 'ok' })}
      {chip(value.difficulty === 'hard', 'Важко', { difficulty: value.difficulty === 'hard' ? undefined : 'hard' })}
      {chip(value.technique === 'degraded', 'Техніка чи амплітуда «пливли»', { technique: value.technique === 'degraded' ? 'good' : 'degraded' })}
      {chip(!!value.pain, 'Був біль', { pain: !value.pain })}
    </div>
  )
}

function Rest({ data, w, now, phase }: { data: AppData; w: ActiveWorkout; now: number; phase: 'rest' | 'transition' }) {
  const left = remainingSec(w, now) ?? 0
  const item = currentItem(w), ex = getExercise(item.exerciseId)
  const last = w.results[w.results.length - 1]
  const doneEx = phase === 'transition' && last ? getExercise(last.exerciseId) : null
  const change = phase === 'transition' && equipmentChange(w)
  const target = targetOf(w)
  return (
    <Layout foot={
      <>
        <button className="btn lime full xl" onClick={() => dispatch({ type: 'SKIP_REST', key: setKey(w) })}>Пропустити відпочинок</button>
        <div className="row" style={{ marginTop: 'var(--s3)' }}>
          <button className="btn ghost grow" onClick={() => dispatch({ type: 'ADJUST_REST', deltaSec: -15, remember: true })}>−15 с</button>
          <button className="btn ghost grow" onClick={() => dispatch({ type: 'ADJUST_REST', deltaSec: 30, remember: false })}>+30 с</button>
        </div>
        {phase === 'rest' && <ExerciseExit w={w} />}
      </>
    }>
      <p className="t-label center">{phase === 'rest' ? 'Відпочинок' : 'Перехід до наступної вправи'}</p>
      <div className="ring" role="timer">
        <svg viewBox="0 0 220 220" aria-hidden="true">
          <circle className="track" cx="110" cy="110" r="100" />
          <circle className="bar" cx="110" cy="110" r="100" strokeDasharray={RING} strokeDashoffset={RING * (1 - Math.min(1, left / Math.max(1, w.timerSec)))} />
        </svg>
        <b className="num">{fmtClock(left)}</b>
      </div>
      <div className={`card next ${change ? 'changed' : ''}`}>
        <p className="t-label">{phase === 'rest' ? 'Далі' : 'Наступна вправа'}</p>
        <p className="t-title">{ex.name}</p>
        <p className="t-body num">{item.kind === 'test' ? testTitle(item.testType!, item.load, data.exercises[ex.id]?.load) : `Підхід ${w.setIndex + 1} з ${setsIn(item)} · ціль ${fmtValue(target!, ex.metric)}`}</p>
        {change && <p className="warn">{item.load.bandId ? `Зміни обладнання: ${loadLabel(data, ex, item.load)}` : 'Далі без резинки'}</p>}
        <LoadTag data={data} ex={ex} load={item.load} />
      </div>
      {doneEx && (
        <div className="feedback">
          <p className="t-cap">{doneEx.name}: як пройшло? Необов’язково.</p>
          <FeedbackChips value={w.feedback[doneEx.id] ?? {}} onChange={(patch) => dispatch({ type: 'FEEDBACK', exerciseId: doneEx.id, patch })} />
        </div>
      )}
    </Layout>
  )
}
