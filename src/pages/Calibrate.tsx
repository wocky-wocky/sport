/** Список калібрування та покроковий майстер однієї вправи. Кожна вправа зберігається окремо. */
import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import type { CalibrationRecord, Exercise, ExerciseId, Load, TestType } from '../domain/types.ts'
import { DAY_LABEL, exercisesFor, findExercise, EXERCISES } from '../domain/catalog.ts'
import { isHarder, isLoadAvailable, loadKey, stepLoad, suggestLoad, variantOf } from '../domain/load.ts'
import { toDay } from '../domain/dates.ts'
import { CONFIG } from '../domain/config.ts'
import { applyCalibration, workingTargets } from '../engine/calibration.ts'
import { update, useData } from '../app/store.ts'
import { playCue, unlockAudio } from '../services/audio.ts'
import { useWakeLock } from '../services/wakeLock.ts'
import { uid } from '../services/uid.ts'
import ExerciseMedia from '../media/ExerciseMedia.tsx'
import { bandName, fmtShort, fmtValue, loadLabel } from '../ui/format.ts'
import { Header, Row, Section, Seg, Stepper, Swatch, Toggle, useArm } from '../ui/components/common.tsx'
import { IconCheck, IconClose, IconTarget } from '../ui/icons.tsx'

export function CalibrationList() {
  const data = useData()
  const done = EXERCISES.filter((e) => data.exercises[e.id]).length
  const next = EXERCISES.find((e) => !data.exercises[e.id] && suggestLoad(e, data.bands))
  return (
    <div className="page">
      <Header title="Калібрування" back="/" />
      <p className="t-body muted">Відкалібровано {done} з {EXERCISES.length}. Не обов’язково все за один день: кожна вправа зберігається окремо.</p>
      {next && <Link to={`/calibrate/${next.id}`} className="btn lime full xl">Далі: {next.name}</Link>}
      {!data.bands.length && <Link to="/bands/new" className="btn ghost full" style={{ marginTop: 'var(--s3)' }}>Додати резинку</Link>}
      {(['upper', 'lower'] as const).map((day) => (
        <Section key={day} title={DAY_LABEL[day]}>
          <div className="card flush list">
            {exercisesFor(day).map((ex) => {
              const s = data.exercises[ex.id]
              const c = s && data.calibrations.find((x) => x.id === s.calibrationId)
              const broken = s && !isLoadAvailable(ex, s.load, data.bands)
              const need = !s && !suggestLoad(ex, data.bands)
              return (
                <Row key={ex.id} to={need ? '/bands/new' : `/calibrate/${ex.id}`}
                  icon={<span className={`tile ${s && !broken ? 'done' : ''}`}>{s && !broken ? <IconCheck size={22} /> : <IconTarget size={22} />}</span>}
                  title={ex.name}
                  sub={need ? 'потрібна резинка' : broken ? 'змінилося обладнання — повтори' : c ? `${fmtValue(c.value, c.metric)} · ${fmtShort(c.date)}` : 'ще ні'} />
              )
            })}
          </div>
        </Section>
      ))}
    </div>
  )
}

export default function CalibrationRoute() {
  const { ex: id } = useParams()
  const ex = findExercise(id)
  return ex ? <Wizard key={ex.id} ex={ex} /> : <Navigate to="/calibrate" replace />
}

type Step = 'technique' | 'warmup' | 'load' | 'perform' | 'result'
const STEPS: Step[] = ['technique', 'warmup', 'load', 'perform', 'result']

function Wizard({ ex }: { ex: Exercise }) {
  const data = useData()
  const nav = useNavigate()
  const state = data.exercises[ex.id]
  const [step, setStep] = useState<Step>('technique')
  const [load, setLoad] = useState<Load | null>(() => (state && isLoadAvailable(ex, state.load, data.bands) ? state.load : suggestLoad(ex, data.bands)))
  const [testType, setTestType] = useState<'max' | 'submax'>('submax')
  const [value, setValue] = useState(0)
  const [rom, setRom] = useState(true)
  const [tempo, setTempo] = useState(true)
  const [rested, setRested] = useState(true)
  const [pain, setPain] = useState(false)
  const [notes, setNotes] = useState('')
  const top = useRef<HTMLDivElement>(null)
  const arm = useArm(step)
  useEffect(() => { top.current?.scrollTo(0, 0) }, [step])
  useWakeLock(data.settings.wakeLock && step === 'perform')

  const exit = () => nav('/calibrate')
  if (!load) {
    return (
      <div className="page">
        <Header title={ex.name} back="/calibrate" />
        <p className="callout">Для цієї вправи потрібна доступна резинка.</p>
        <Link to="/bands/new" className="btn lime full">Додати резинку</Link>
      </div>
    )
  }
  const variant = variantOf(ex, load.variantId)!
  const technique = rom && tempo ? 'good' : 'degraded'
  // повторне калібрування тим самим навантаженням — контрольний тест із обмеженим стрибком
  const same = !!state && loadKey(state.load) === loadKey(load)
  const harder = !!state && !same && isLoadAvailable(ex, state.load, data.bands) && isHarder(ex, state.load, load, data.bands)
  const kind: TestType = harder ? 'heavier' : same && testType === 'max' ? 'monthly' : testType
  const draft = (): CalibrationRecord => ({
    id: 'preview', exerciseId: ex.id as ExerciseId, load, at: new Date().toISOString(), date: toDay(), value, metric: ex.metric,
    testType: kind, conditions: { fullRom: rom, controlledTempo: tempo, rested }, technique, notes: notes.trim(), workoutId: null,
  })
  // показуємо рівно ті цілі, які буде збережено
  const preview = { ...workingTargets(ex, value, kind, technique), targets: applyCalibration(data, draft()).exercises[ex.id]!.targets }
  const other = stepLoad(ex, load, data.bands, preview.fit === 'too-hard' ? 'lighter' : 'heavier')
  const bands = data.bands.filter((b) => b.status === 'available')
  const hasBands = bands.length > 0

  const pickVariant = (id: string) => {
    const v = variantOf(ex, id)!
    setLoad(v.usesBand
      ? { variantId: id, bandId: load.bandId ?? bands[0]?.id ?? null, setupId: load.bandId ? load.setupId : ex.setups[0]?.id ?? 'none' }
      : { variantId: id, bandId: null, setupId: 'none' })
  }
  const save = () => {
    const record = { ...draft(), id: uid() }
    update((d) => applyCalibration(d, record))
    const next = EXERCISES.find((e) => e.id !== ex.id && e.day === ex.day && !data.exercises[e.id] && suggestLoad(e, data.bands))
    nav(next ? `/calibrate/${next.id}` : '/calibrate', { replace: true })
  }
  const retry = (l: Load) => { setLoad(l); setValue(0); setStep('perform') }
  const index = STEPS.indexOf(step)

  const body = {
    technique: (
      <>
        <ExerciseMedia ex={ex} variantId={load.variantId} />
        <ol className="steps">{ex.technique.map((t) => <li key={t}>{t}</li>)}</ol>
        {ex.safety.map((t) => <p key={t} className="callout">{t}</p>)}
      </>
    ),
    warmup: (
      <ul className="steps">
        <li>3–5 хвилин легкого руху: крокування, кола суглобами.</li>
        <li>Один легкий підхід цієї вправи на 5–8 повторень{ex.metric === 'seconds' ? ' (або 10 с планки з колін)' : ''}.</li>
        <li>Відпочинь 1–2 хвилини перед тестом.</li>
        <li>Не калібруйся з болем або дуже втомленим.</li>
      </ul>
    ),
    load: (
      <>
        {ex.variants.length > 1 && (
          <fieldset><legend className="t-label">Варіант (від легшого)</legend>
            <div className="chips">{ex.variants.map((v) => <button key={v.id} className={`chip-btn ${v.id === load.variantId ? 'on' : ''}`} disabled={v.usesBand && !hasBands} onClick={() => pickVariant(v.id)}>{v.name}</button>)}</div>
          </fieldset>
        )}
        {variant.usesBand && (
          <>
            <fieldset><legend className="t-label">Резинка (від легшої)</legend>
              <div className="card flush list">
                {bands.map((b) => (
                  <button key={b.id} className={`item ${b.id === load.bandId ? 'selected' : ''}`} aria-pressed={b.id === load.bandId} onClick={() => setLoad({ ...load, bandId: b.id })}>
                    <Swatch color={b.color} size={28} /><span className="grow"><span className="item-title">{b.name}</span></span>{b.id === load.bandId && <IconCheck />}
                  </button>
                ))}
              </div>
            </fieldset>
            {ex.setups.length > 1 && (
              <fieldset><legend className="t-label">Як закріпити</legend>
                <div className="chips">{ex.setups.map((s) => <button key={s.id} className={`chip-btn ${s.id === load.setupId ? 'on' : ''}`} onClick={() => setLoad({ ...load, setupId: s.id })}>{s.name}</button>)}</div>
              </fieldset>
            )}
          </>
        )}
        <fieldset><legend className="t-label">Тип тесту</legend>
          <Seg label="Тип тесту" value={testType} onChange={setTestType} options={[['submax', 'Із запасом'], ['max', 'Максимум']]} />
          <p className="t-cap">{testType === 'submax' ? 'Рекомендовано на старті: зупинись, коли відчуваєш, що лишилось 2–3 повторення чи кілька секунд.' : 'Стільки, скільки вийде з правильною технікою. Без примусових повторень і болю.'}</p>
        </fieldset>
      </>
    ),
    perform: (
      <>
        <p className="t-body muted">{loadLabel(data, ex, load)}</p>
        <p className="cue">{ex.cue}</p>
        {ex.metric === 'seconds' ? <HoldTimer value={value} onChange={setValue} settings={data.settings} /> : (
          <><p className="target">Виконай і вкажи кількість правильних повторень</p><Stepper value={value} onChange={setValue} unit="повторень" /></>
        )}
        <fieldset><legend className="t-label">Умови</legend>
          <div className="card flush list">
            <Toggle label="Повна амплітуда" checked={rom} onChange={setRom} />
            <Toggle label="Рівний контрольований темп" checked={tempo} onChange={setTempo} />
            <Toggle label="Був відпочивший" checked={rested} onChange={setRested} />
            <Toggle label="Відчув біль або дискомфорт" checked={pain} onChange={setPain} />
          </div>
          <label className="field">Примітка<input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={200} /></label>
        </fieldset>
      </>
    ),
    result: pain ? (
      <p className="callout">Результат із болем не зберігається і не використовується. Припини вправу; якщо біль не минає, звернись до фахівця.</p>
    ) : (
      <>
        <div className="card stats">
          <div className="stat"><b>{value}</b><span>{ex.metric === 'seconds' ? 'секунд у тесті' : 'повторень у тесті'}</span></div>
          <div className="stat"><b>{preview.targets.join('/')}</b><span>робочі цілі</span></div>
        </div>
        <p className="t-body">{loadLabel(data, ex, load)}</p>
        <p className="t-cap">Перші тижні — по 2 підходи. Ціль — стартовий орієнтир ({Math.round((ex.metric === 'seconds' ? CONFIG.calibration.holdFraction : kind === 'submax' ? CONFIG.calibration.submaxFraction : CONFIG.calibration.maxFraction) * 100)}% від результату), а не точний запас повторень.</p>
        {kind === 'heavier' && preview.fit === 'too-hard' && <p className="callout">Результат збережеться в історії, але програма лишиться на поточному навантаженні.</p>}
        {preview.fit === 'too-hard' && <p className="callout">Заважко для діапазону {ex.range[0]}–{ex.range[1]}. {other ? `Краще перевірити легше: ${loadLabel(data, ex, other)}.` : 'Легшого варіанта немає: цілі будуть нижчими за діапазон.'}</p>}
        {preview.fit === 'too-easy' && <p className="callout">Результат вищий за діапазон {ex.range[0]}–{ex.range[1]}. {other ? `Варто перевірити важче: ${bandName(data, other.bandId)} (${variantOf(ex, other.variantId)?.name}).` : 'Важчого варіанта поки немає.'}</p>}
        {preview.fit !== 'ok' && other && <button className="btn ghost full" onClick={() => retry(other)}>Перевірити {preview.fit === 'too-hard' ? 'легше' : 'важче'} зараз (після відпочинку)</button>}
      </>
    ),
  }[step]

  const title = { technique: 'Техніка', warmup: 'Розминка', load: 'Навантаження', perform: 'Тест', result: 'Результат' }[step]
  return (
    <div className="session" onPointerDown={unlockAudio}>
      <div className="session-top">
        <button className="icon-btn" onClick={exit} aria-label="Закрити калібрування"><IconClose size={22} /></button>
        <div className="progress"><i style={{ width: `${((index + 1) / STEPS.length) * 100}%` }} /></div>
      </div>
      <div className="session-body stack" ref={top} key={step}>
        <div><p className="t-label">Калібрування · {title}</p><h1 className="ex-title">{ex.name}</h1></div>
        {body}
      </div>
      <div className="session-foot row" onClickCapture={arm}>
        {index > 0 && <button className="btn ghost" onClick={() => setStep(STEPS[index - 1])}>Назад</button>}
        {step === 'result'
          ? (pain ? <button className="btn lime grow xl" onClick={exit}>Закрити</button> : <button className="btn lime grow xl" onClick={save}>Зберегти</button>)
          : <button className="btn lime grow xl" disabled={step === 'perform' && value < 1 && !pain} onClick={() => setStep(STEPS[index + 1])}>{step === 'perform' ? 'Показати результат' : 'Далі'}</button>}
      </div>
    </div>
  )
}

/** Секундомір утримання на позначках часу; відлік 5 с, щоб прийняти позу. */
function HoldTimer({ value, onChange, settings }: { value: number; onChange: (v: number) => void; settings: Parameters<typeof playCue>[1] }) {
  const [startAt, setStartAt] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now)
  const [hidden, setHidden] = useState(false)
  const beeped = useRef(0)
  useEffect(() => {
    if (startAt == null) return
    const id = setInterval(() => setNow(Date.now()), 200)
    const vis = () => { if (document.hidden) setHidden(true); setNow(Date.now()) }
    document.addEventListener('visibilitychange', vis)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', vis) }
  }, [startAt])
  const elapsed = startAt == null ? 0 : Math.floor((now - startAt) / 1000)
  useEffect(() => {
    if (startAt != null && elapsed < 0 && elapsed >= -3 && beeped.current !== elapsed) { beeped.current = elapsed; playCue('tick', settings) }
    if (startAt != null && elapsed === 0 && beeped.current !== 0) { beeped.current = 0; playCue('restDone', settings) }
  }, [elapsed, startAt, settings])

  if (startAt != null) {
    return (
      <>
        <div className="bigtime" role="timer">{elapsed < 0 ? -elapsed : elapsed}<small>{elapsed < 0 ? 'приготуйся' : 'секунд утримання'}</small></div>
        <button className="btn outline full xl" onClick={() => { onChange(Math.max(0, elapsed)); setStartAt(null) }}>Стоп</button>
      </>
    )
  }
  return (
    <>
      <button className="btn outline full xl" onClick={() => { unlockAudio(); setHidden(false); beeped.current = -99; setNow(Date.now()); setStartAt(Date.now() + 5000) }}>{value ? 'Заново' : 'Запустити секундомір'}</button>
      {hidden && <p className="callout">Під час утримання застосунок був у фоні — перевір кількість секунд.</p>}
      <p className="target">Або вкажи секунди вручну</p>
      <Stepper value={value} onChange={onChange} unit="секунд" />
    </>
  )
}
