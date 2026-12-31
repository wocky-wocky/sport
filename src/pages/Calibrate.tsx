/** Список калібрування та покроковий майстер однієї вправи. Кожна вправа зберігається окремо. */
import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import type { Band, CalibrationRecord, Exercise, ExerciseId, Load, Side, SideValues, TestType } from '../domain/types.ts'
import { guideFor, isUnilateral, setupOf, SIDE, sidesValue } from '../domain/sides.ts'
import { DAY_LABEL, exercisesFor, findExercise, EXERCISES } from '../domain/catalog.ts'
import { isHarder, isLoadAvailable, isUsableBand, loadKey, harderAfter, startBandFor, stepLoad, testCap, suggestLoad, variantOf } from '../domain/load.ts'
import { toDay } from '../domain/dates.ts'
import { allowedSetups, allowedVariants, isLoadAllowed } from '../domain/availability.ts'
import { withDemoMedia } from '../media/adapter.ts'
import { CONFIG } from '../domain/config.ts'
import { applyCalibration, exclusionOf, workingTargets } from '../engine/calibration.ts'
import { update, useData } from '../app/store.ts'
import { playCue, unlockAudio } from '../services/audio.ts'
import { useWakeLock } from '../services/wakeLock.ts'
import { uid } from '../services/uid.ts'
import ExerciseMedia from '../media/ExerciseMedia.tsx'
import { bandName, bandSpecs, fmtResult, fmtShort, loadLabel } from '../ui/format.ts'
import { Header, LoadTag, Row, Section, Seg, Stepper, Swatch, Toggle, useArm } from '../ui/components/common.tsx'
import { IconCheck, IconClose, IconTarget } from '../ui/icons.tsx'

export function CalibrationList() {
  const data = useData()
  const saved = findExercise((useLocation().state as { saved?: string } | null)?.saved)
  const ready = (e: Exercise) => !!data.exercises[e.id] && !data.exercises[e.id]!.needsRecalibration
  const done = EXERCISES.filter(ready).length
  const waiting = EXERCISES.filter((e) => !ready(e) && suggestLoad(e, data.bands))
  const next = waiting.find((e) => e.day === saved?.day) ?? waiting[0]
  return (
    <div className="page">
      <Header title="Калібрування" back="/" />
      <div className="calprogress">
        <p className="t-title num">{done}/{EXERCISES.length} вправ</p>
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={EXERCISES.length} aria-valuenow={done} aria-label="Відкалібровані вправи"><i style={{ width: `${(done / EXERCISES.length) * 100}%` }} /></div>
      </div>
      {saved && <p className="callout" role="status">Збережено: {saved.name}. Не обов’язково робити все сьогодні.</p>}
      {!saved && <p className="t-cap">Кожна вправа зберігається окремо. Решту можна зробити іншого дня.</p>}
      {next && <Link to={`/calibrate/${next.id}`} className="btn lime full xl" style={{ marginTop: 'var(--s3)' }}>Далі: {next.name}</Link>}
      {done > 0 && <Link to="/" className="btn text full">Закінчити на сьогодні</Link>}
      {!data.bands.some(isUsableBand) && <Link to="/bands" className="btn ghost full" style={{ marginTop: 'var(--s3)' }}>Налаштування обладнання</Link>}
      {(['upper', 'lower'] as const).map((day) => (
        <Section key={day} title={DAY_LABEL[day]}>
          <div className="card flush list">
            {exercisesFor(day).map((ex) => {
              const s = data.exercises[ex.id]
              const c = s && data.calibrations.find((x) => x.id === s.calibrationId)
              const broken = s && (s.needsRecalibration || !isLoadAllowed(ex, s.load) || !isLoadAvailable(ex, s.load, data.bands))
              const plan = startLoad(ex, data.bands)
              const need = !s && !plan
              // введене, але не збережене: видно в списку, дотик повертає до того самого кроку
              const draft = loadDraft(ex.id)
              const unsaved = !need && !s?.painHold && !s?.painReturn && draft ? draftValue(draft) : null
              return (
                <Row key={ex.id} to={need ? '/bands' : `/calibrate/${ex.id}`}
                  icon={<span className={`tile ${s && !broken ? 'done' : ''}`}>{s && !broken ? <IconCheck size={22} /> : <IconTarget size={22} />}</span>}
                  title={ex.name}
                  sub={need ? 'потрібна резинка' : unsaved != null ? `введено ${unsaved}, але не збережено — натисни, щоб завершити` : s?.painHold ? 'на паузі через біль' : s?.painReturn ? 'повернення після болю' : broken ? 'змінилося обладнання — повтори' : c ? `${fmtResult(c)} · ${fmtShort(c.date)}${s?.provisional ? ' · попереднє' : ''}` : plan?.bandId ? `резинка: ${bandName(data, plan.bandId)}` : 'без резинки'} />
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

type Step = 'technique' | 'load' | 'perform' | 'result'
const STEPS: Step[] = ['technique', 'load', 'perform', 'result']

function Wizard({ ex }: { ex: Exercise }) {
  const data = useData()
  const nav = useNavigate()
  const state = data.exercises[ex.id]
  // чернетка переживає перезавантаження того самого дня
  const [draftSaved] = useState(() => loadDraft(ex.id))
  const [step, setStep] = useState<Step>(draftSaved?.step ?? 'technique')
  const usable = (l: Load) => isLoadAllowed(ex, l) && isLoadAvailable(ex, l, data.bands)
  const [load, setLoad] = useState<Load | null>(() => {
    const kept = draftSaved?.load
    if (kept && usable(kept)) return kept
    if (state && usable(state.load)) return state.load
    return startLoad(ex, data.bands)
  })
  /** Повторний тест того самого навантаження: контрольний (прогрес зберігається) чи перерахунок цілей. */
  const [purpose, setPurpose] = useState<'control' | 'recalibrate'>(draftSaved?.purpose ?? 'control')
  const [testType, setTestType] = useState<'max' | 'submax'>(draftSaved?.testType ?? 'submax')
  const [value, setValue] = useState<number | null>(draftSaved?.value ?? null)
  const [sides, setSides] = useState<SideValues>(draftSaved?.sides ?? NO_SIDES)
  const [rom, setRom] = useState(draftSaved?.rom ?? true)
  const [tempo, setTempo] = useState(draftSaved?.tempo ?? true)
  const [rested, setRested] = useState(draftSaved?.rested ?? true)
  const [pain, setPain] = useState(false)
  const [notes, setNotes] = useState(draftSaved?.notes ?? '')
  useEffect(() => {
    if (step !== 'technique') saveDraft(ex.id, { v: 3, day: toDay(), step, load, testType, purpose, value, sides, rom, tempo, rested, notes })
  }, [ex.id, step, load, testType, purpose, value, sides, rom, tempo, rested, notes])
  const top = useRef<HTMLDivElement>(null)
  const arm = useArm(step)
  useEffect(() => { top.current?.scrollTo(0, 0) }, [step])
  useWakeLock(data.settings.wakeLock && step === 'perform')

  const exit = () => nav('/calibrate')
  const [leaving, setLeaving] = useState(false)
  const returning = !!state?.painReturn && !state.needsRecalibration && usable(state.load)
  if (state?.painHold || returning) {
    return (
      <div className="page stack">
        <Header title={ex.name} back="/calibrate" />
        <p className="callout">{state?.painHold
          ? 'Вправу призупинено через біль, тому тест зараз недоступний. Коли вирішиш повернутися, спершу буде полегшене тренування.'
          : 'Триває повернення після болю: спершу пройди полегшене тренування. Тести відкриються після нього.'}</p>
        <p className="t-cap">Повідомлення «біль минув» — твоє рішення, а не медичне підтвердження безпеки. Якщо біль повторюється, звернись до фахівця.</p>
        <Link to={`/exercise/${ex.id}`} className="btn lime full">До вправи</Link>
      </div>
    )
  }
  if (!load) {
    return (
      <div className="page">
        <Header title={ex.name} back="/calibrate" />
        <p className="callout">Для цієї вправи потрібна доступна резинка.</p>
        <Link to="/bands" className="btn lime full">Налаштування обладнання</Link>
      </div>
    )
  }
  const variant = variantOf(ex, load.variantId)!
  const technique = rom && tempo ? 'good' : 'degraded'
  // повторне калібрування тим самим навантаженням — контрольний тест із обмеженим стрибком
  const same = !!state && loadKey(state.load) === loadKey(load)
  const harder = !!state && !same && isLoadAvailable(ex, state.load, data.bands) && isHarder(ex, state.load, load, data.bands)
  const control = same && !state!.needsRecalibration && purpose === 'control'
  const kind: TestType = harder ? 'heavier' : control ? 'monthly' : testType
  const uni = isUnilateral(ex.id, load)
  /** Результат тесту; для односторонньої — слабша сторона, і лише коли є обидві. */
  const result = !uni ? value : sides.left != null && sides.right != null ? sidesValue(sides) : null
  const entered = uni ? result != null && result >= 1 : value != null && value >= 1
  const gap = uni && result != null ? Math.abs(sides.left! - sides.right!) : 0
  const guide = guideFor(ex, load)
  const draft = (): CalibrationRecord => ({
    id: 'preview', exerciseId: ex.id as ExerciseId, load, at: new Date().toISOString(), date: toDay(), value: result ?? 0, metric: ex.metric,
    ...(uni ? { sides: { left: sides.left ?? 0, right: sides.right ?? 0 } } : {}),
    testType: kind, conditions: { fullRom: rom, controlledTempo: tempo, rested }, technique, notes: notes.trim(), workoutId: null,
  })
  // показуємо рівно ті цілі, які буде збережено
  const after = applyCalibration(data, draft())
  const preview = { ...workingTargets(ex, result ?? 0, kind, technique), targets: after.exercises[ex.id]!.targets }
  // пояснення рівно тих рішень, які буде збережено
  const verdicts = after.decisions.slice(data.decisions.length).filter((d) => !['CALIBRATED', 'CALIBRATION_TOO_EASY', 'CALIBRATION_TOO_HARD'].includes(d.code))
  const reference = [...data.calibrations].reverse().find((c) => c.exerciseId === ex.id && loadKey(c.load) === loadKey(load) && !exclusionOf(data, c))
  const other = preview.fit === 'too-hard' ? stepLoad(ex, load, data.bands, 'lighter') : harderAfter(ex, load, data.bands, result ?? 0)
  const start = startBandFor(ex, data.bands, load.setupId)
  const recommended = ex.setups.find((s) => s.id === load.setupId)?.startBand ?? ex.startBand
  /** Рекомендовану резинку міняємо разом зі способом; вибрану вручну не чіпаємо. */
  const pickSetup = (setupId: string) => setLoad({ ...load, setupId, bandId: load.bandId === start?.id ? startBandFor(ex, data.bands, setupId)?.id ?? load.bandId : load.bandId })
  const bands = data.bands.filter(isUsableBand)
  const variants = allowedVariants(ex)
  const setups = allowedSetups(ex, variant)
  const hasBands = bands.length > 0

  const pickVariant = (id: string) => {
    const v = variantOf(ex, id)!
    const allowed = allowedSetups(ex, v)
    setLoad(v.usesBand
      ? { variantId: id, bandId: load.bandId ?? bands[0]?.id ?? null, setupId: allowed.some((x) => x.id === load.setupId) ? load.setupId : allowed[0]?.id ?? 'none' }
      : { variantId: id, bandId: null, setupId: 'none' })
  }
  const save = () => {
    const record = { ...draft(), id: uid() }
    update((d) => applyCalibration(d, record))
    saveDraft(ex.id, null)
    nav('/calibrate', { replace: true, state: { saved: ex.id } })
  }
  const retry = (l: Load) => { setLoad(l); setValue(null); setSides(NO_SIDES); setStep('perform') }
  const index = STEPS.indexOf(step)

  const body = {
    technique: (
      <>
        <div className="card take"><span className="t-label">{variant.usesBand ? 'Візьми цю резинку' : 'Без резинки'}</span><LoadTag data={data} ex={ex} load={load} big /></div>
        <ExerciseMedia ex={ex} load={load} />
        <ol className="steps">{guide.technique.map((t) => <li key={t}>{t}</li>)}</ol>
        {guide.safety.map((t) => <p key={t} className="callout">{t}</p>)}
        <p className="t-cap">Перед тестом можна коротко розігріти м’язи й суглоби легким рухом, не втомлюючись. Розминка необов’язкова. Не калібруйся з болем.</p>
      </>
    ),
    load: (
      <>
        {variants.length > 1 && (
          <fieldset><legend className="t-label">Варіант (від легшого)</legend>
            <div className="chips">{variants.map((v) => <button key={v.id} className={`chip-btn ${v.id === load.variantId ? 'on' : ''}`} disabled={v.usesBand && !hasBands} onClick={() => pickVariant(v.id)}>{v.name}</button>)}</div>
          </fieldset>
        )}
        {variant.usesBand && (
          <>
            <fieldset><legend className="t-label">Резинка (від легшої)</legend>
              <div className="card flush list">
                {bands.map((b) => (
                  <button key={b.id} className={`item ${b.id === load.bandId ? 'selected' : ''}`} aria-pressed={b.id === load.bandId} onClick={() => setLoad({ ...load, bandId: b.id })}>
                    <Swatch color={b.color} size={28} /><span className="grow"><span className="item-title">{b.name}</span>{bandSpecs(b) && <span className="item-sub num">{bandSpecs(b)}</span>}{b.id === start?.id && b.id === recommended && <span className="item-sub start-band">радимо почати з неї</span>}</span>{b.id === load.bandId && <IconCheck />}
                  </button>
                ))}
              </div>
            </fieldset>
            {setups.length > 1 && (
              <fieldset><legend className="t-label">Як закріпити</legend>
                <div className="chips">{setups.map((s) => <button key={s.id} className={`chip-btn ${s.id === load.setupId ? 'on' : ''}`} onClick={() => pickSetup(s.id)}>{s.name}</button>)}</div>
              </fieldset>
            )}
            {/* спосіб із власною технікою відрізняється від показаної на першому кроці */}
            {setupOf(ex, load)?.guide && (
              <fieldset><legend className="t-label">Техніка для цього способу</legend>
                <ol className="steps">{guide.technique.map((t) => <li key={t}>{t}</li>)}</ol>
                {guide.safety.map((t) => <p key={t} className="callout">{t}</p>)}
              </fieldset>
            )}
          </>
        )}
        {same && !state!.needsRecalibration && (
          <fieldset><legend className="t-label">Мета</legend>
            <Seg label="Мета тесту" value={purpose} onChange={setPurpose} options={[['control', 'Контрольний'], ['recalibrate', 'Перерахувати']]} />
            <p className="t-cap">{purpose === 'control' ? 'Максимум із чистою технікою. Робочі цілі не перераховуються за формулою.' : 'Цілі буде розраховано заново з результату; вони можуть стати нижчими.'}</p>
          </fieldset>
        )}
        {!control && (
          <fieldset><legend className="t-label">Тип тесту</legend>
            <Seg label="Тип тесту" value={testType} onChange={setTestType} options={[['submax', 'Із запасом'], ['max', 'Максимум']]} />
            <p className="t-cap">{testType === 'submax' ? 'Рекомендовано на старті: зупинись, коли відчуваєш, що лишилось 2–3 повторення чи кілька секунд.' : 'Максимум якісних повторень: зупинись, коли техніка починає псуватись. Не продовжуй через біль.'}</p>
          </fieldset>
        )}
      </>
    ),
    perform: (
      <>
        <p className="t-body muted">{loadLabel(data, ex, load)}</p>
        <p className="cue">{guide.cue}</p>
        {uni ? (
          <>
            <p className="target">Протестуй обидві руки в один день, між ними відпочинь. Введи повторення кожної.</p>
            {(['left', 'right'] as Side[]).map((side) => (
              <fieldset key={side}><legend className="t-label">{SIDE[side].hand}</legend>
                <Stepper value={sides[side]} onChange={(v) => setSides((s) => ({ ...s, [side]: v }))} unit={`повторень ${SIDE[side].handIns}`} />
              </fieldset>
            ))}
          </>
        ) : ex.metric === 'seconds' ? <HoldTimer value={value} onChange={setValue} settings={data.settings} /> : (
          <><p className="target">{kind === 'submax' ? 'Зупинись із запасом 2–3 повторення й введи кількість правильних повторень' : 'Виконай максимум якісних повторень із правильною технікою (без болю) і введи їх кількість'}</p><p className="callout">Ціль — важко за {ex.range[0]}–{ex.range[1]} повторень. Дійшов до {testCap(ex)} — зупинись і введи {testCap(ex)}: це залегко, далі візьмемо важче.</p><Stepper value={value} onChange={setValue} unit="повторень" /></>
        )}
        <p className="refs num">{reference ? `Довідка — минулого разу в тесті: ${fmtResult(reference)} (${fmtShort(reference.date)})` : 'З цим навантаженням тесту ще не було'}</p>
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
          <div className="stat"><b>{result ?? '—'}</b><span>{uni ? 'слабша рука' : ex.metric === 'seconds' ? 'секунд у тесті' : 'повторень у тесті'}</span></div>
          <div className="stat"><b>{preview.targets.join('/')}</b><span>{uni ? 'цілі на кожну руку' : 'робочі цілі'}</span></div>
        </div>
        {uni && <p className="t-body num">{SIDE.left.hand}: {sides.left ?? '—'} · {SIDE.right.hand.toLowerCase()}: {sides.right ?? '—'}. Програма рахується від слабшої.</p>}
        {gap > CONFIG.calibration.sideGapNotice && <p className="callout">Різниця між руками — {gap} повт. Це лише інформація, а не оцінка здоров’я. Якщо є біль чи вона тебе турбує, звернись до фахівця.</p>}
        <p className="t-body">{loadLabel(data, ex, load)}</p>
        {control ? null : <p className="t-cap">Перші тижні — по 2 підходи. Ціль — стартовий орієнтир ({Math.round((ex.metric === 'seconds' ? CONFIG.calibration.holdFraction : kind === 'submax' ? CONFIG.calibration.submaxFraction : CONFIG.calibration.maxFraction) * 100)}% від результату), а не точний запас повторень.</p>}
        {verdicts.map((d) => <p key={d.code} className="callout">{d.text}</p>)}
        {!control && preview.fit === 'too-hard' && <p className="callout">Заважко для діапазону {ex.range[0]}–{ex.range[1]}. {other ? `Краще перевірити легше: ${loadLabel(data, ex, other)}.` : 'Легшого варіанта немає: цілі будуть нижчими за діапазон.'}</p>}
        {!control && preview.fit === 'too-easy' && <p className="callout">Результат вищий за діапазон {ex.range[0]}–{ex.range[1]}. {other ? `Варто перевірити важче: ${bandName(data, other.bandId)} (${variantOf(ex, other.variantId)?.name}).` : 'Важчого варіанта поки немає.'}</p>}
        {!control && preview.fit !== 'ok' && other && <button className="btn ghost full" onClick={() => retry(other)}>Перевірити {preview.fit === 'too-hard' ? 'легше' : 'важче'} зараз (після відпочинку)</button>}
      </>
    ),
  }[step]

  const title = { technique: 'Техніка', load: 'Навантаження', perform: 'Тест', result: 'Результат' }[step]
  return (
    <div className="session" onPointerDown={unlockAudio}>
      <div className="session-top">
        <button className="icon-btn" onClick={() => (entered && !pain ? setLeaving(true) : exit())} aria-label="Закрити калібрування"><IconClose size={22} /></button>
        <div className="progress"><i style={{ width: `${((index + 1) / STEPS.length) * 100}%` }} /></div>
      </div>
      <div className="session-body stack" ref={top} key={step}>
        <div><p className="t-label">Калібрування · {title}</p><h1 className="ex-title">{ex.name}</h1></div>
        {body}
      </div>
      {leaving && (
        <div className="session-foot stack" role="alertdialog" aria-label="Зберегти результат?">
          <p className="item-title">Зберегти результат: {result} {ex.metric === 'seconds' ? 'с' : 'повт.'}?</p>
          <button className="btn lime full xl" onClick={save}>Зберегти й вийти</button>
          <div className="row">
            <button className="btn ghost grow" onClick={() => setLeaving(false)}>Назад до тесту</button>
            <button className="btn text danger" onClick={() => { saveDraft(ex.id, null); exit() }}>Не зберігати</button>
          </div>
        </div>
      )}
      <div className="session-foot row" hidden={leaving} style={leaving ? { display: 'none' } : undefined} onClickCapture={arm}>
        {index > 0 && <button className="btn ghost" onClick={() => setStep(STEPS[index - 1])}>Назад</button>}
        {step === 'result'
          ? (pain ? <button className="btn lime grow xl" onClick={exit}>Закрити</button> : <button className="btn lime grow xl" disabled={!entered} onClick={save}>Зберегти</button>)
          : <button className="btn lime grow xl" disabled={step === 'perform' && !entered && !pain} onClick={() => setStep(STEPS[index + 1])}>{step === 'perform' ? (result == null && !pain ? (uni ? 'Введи обидві руки' : 'Введи результат') : 'Показати результат') : 'Далі'}</button>}
      </div>
    </div>
  )
}

/** Секундомір утримання на позначках часу; відлік 5 с, щоб прийняти позу. Результат людина вводить сама. */
function HoldTimer({ value, onChange, settings }: { value: number | null; onChange: (v: number | null) => void; settings: Parameters<typeof playCue>[1] }) {
  const [startAt, setStartAt] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now)
  const [measured, setMeasured] = useState<number | null>(null)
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
    if (startAt != null && elapsed === 0 && beeped.current !== 0) { beeped.current = 0; playCue('holdStart', settings) }
  }, [elapsed, startAt, settings])

  if (startAt != null) {
    return (
      <>
        <div className="bigtime" role="timer">{elapsed < 0 ? -elapsed : elapsed}<small>{elapsed < 0 ? 'приготуйся' : 'секунд утримання'}</small></div>
        <button className="btn outline full xl" onClick={() => { setMeasured(Math.max(0, elapsed)); setStartAt(null); playCue('timedDone', settings) }}>Стоп</button>
      </>
    )
  }
  return (
    <>
      <button className="btn outline full xl" onClick={() => { unlockAudio(); setHidden(false); setMeasured(null); onChange(null); beeped.current = -99; setNow(Date.now()); setStartAt(Date.now() + 5000) }}>{measured != null ? 'Заново' : 'Запустити секундомір'}</button>
      {measured != null && <p className="target num">Секундомір: <b>{measured} с</b></p>}
      {hidden && <p className="callout">Під час утримання застосунок був у фоні — показ секундоміра може бути завищений.</p>}
      <p className="target">Тримай якомога довше, поки поза правильна. Введи, скільки секунд тримав</p>
      <Stepper value={value} onChange={onChange} unit="секунд" />
    </>
  )
}

/** З чого почати вправу: спосіб, для якого є відео, і рекомендована для нього резинка. */
function startLoad(ex: Exercise, bands: Band[]): Load | null {
  const base = suggestLoad(ex, bands)
  const demo = withDemoMedia(ex, base, startBandFor(ex, bands)?.id ?? null)
  if (!demo || !isLoadAllowed(ex, demo) || !isLoadAvailable(ex, demo, bands)) return base
  return demo.bandId ? { ...demo, bandId: startBandFor(ex, bands, demo.setupId)?.id ?? demo.bandId } : demo
}

const NO_SIDES: SideValues = { left: null, right: null }
interface Draft { v?: 3; day: string; step: Step; load: Load | null; testType: 'max' | 'submax'; purpose?: 'control' | 'recalibrate'; value: number | null; sides?: SideValues; rom: boolean; tempo: boolean; rested: boolean; notes: string }
const draftKey = (id: string) => `sport.calibration-draft.${id}`
function loadDraft(id: string): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(id)) ?? 'null') as Draft | null
    const num = (v: unknown) => v === null || Number.isFinite(v)
    if (d && (d.step as string) === 'warmup') d.step = 'load'
    return d && d.day === toDay() && STEPS.includes(d.step) && num(d.value) && (!d.sides || (num(d.sides.left) && num(d.sides.right)))
      // порожня чернетка до зміни стартових резинок тримала б стару, залегку
      && (d.v === 3 || draftValue(d) != null) ? d : null
  } catch { return null }
}
/** Введений у чернетці результат (для двох рук — слабша, коли є обидві); null — ще нічого не введено. */
function draftValue(d: Draft) {
  const v = d.sides && d.sides.left != null && d.sides.right != null ? Math.min(d.sides.left, d.sides.right) : d.value
  return v != null && v >= 1 ? v : null
}
function saveDraft(id: string, d: Draft | null) {
  try { if (d) localStorage.setItem(draftKey(id), JSON.stringify(d)); else localStorage.removeItem(draftKey(id)) } catch { /* чернетка необов'язкова */ }
}
