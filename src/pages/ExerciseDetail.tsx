import { useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { findExercise, MUSCLE_LABEL } from '../domain/catalog.ts'
import { toDay } from '../domain/dates.ts'
import { demoLoad } from '../media/adapter.ts'
import { guideFor, isUnilateral } from '../domain/sides.ts'
import { isLoadAllowed } from '../domain/availability.ts'
import { exerciseSeries } from '../engine/stats.ts'
import { testDueDate } from '../engine/planner.ts'
import { exclusionOf } from '../engine/calibration.ts'
import { resumeAfterPain } from '../app/ops.ts'
import { update, useData } from '../app/store.ts'
import ExerciseMedia from '../media/ExerciseMedia.tsx'
import { fmtDate, fmtResult, fmtShort, fmtValue, loadLabel, testTitle } from '../ui/format.ts'
import { Header, LoadTag, Row, Section, Toggle } from '../ui/components/common.tsx'

const KIND = { max: 'максимум', submax: 'із запасом', monthly: 'контрольний', heavier: 'тест важчого', return: 'після перерви' }

export default function ExerciseDetail() {
  const { id } = useParams()
  const data = useData()
  const [ready, setReady] = useState(false)
  const ex = findExercise(id)
  if (!ex) return <Navigate to="/exercises" replace />
  const s = data.exercises[ex.id]
  const series = exerciseSeries(data, ex.id)
  const calibrations = data.calibrations.filter((c) => c.exerciseId === ex.id).reverse()
  const test = s && data.calibrations.find((c) => c.id === s.calibrationId)
  const decision = [...data.decisions].reverse().find((d) => d.exerciseId === ex.id)
  const today = toDay()
  const shown = s?.load ?? demoLoad(ex)
  const guide = guideFor(ex, shown)
  const perSide = isUnilateral(ex.id, shown) ? ' на кожну руку' : ''
  const due = s && (s.pendingTest
    ? `${testTitle(s.pendingTest.reason, s.pendingTest.load, s.load)}${s.pendingTest.reason === 'heavier' && s.heavierBlockedUntil && s.heavierBlockedUntil > today ? ` — не раніше ${fmtDate(s.heavierBlockedUntil)}` : ' — у найближчому тренуванні'}`
    : s.recalibrationAdvised ? 'Контроль після перерви — рекомендовано' : `Місячний контрольний тест: ${testDueDate(s) <= today ? 'Вже час' : fmtDate(testDueDate(s))}`)

  return (
    <div className="page">
      <Header title={ex.name} back="/exercises" />
      <ExerciseMedia ex={ex} load={s?.load} />

      {s?.painHold && (
        <div className="card stack" style={{ marginTop: 'var(--s4)' }} role="group" aria-label="Пауза через біль">
          <p className="t-title">На паузі через біль</p>
          <p className="t-body">Вправа не входить у тренування, і навантаження не зростатиме. Повертайся лише тоді, коли біль минув. Це не медичний висновок: якщо біль повторюється, звернись до фахівця.</p>
          <p className="t-cap">Це твоя власна оцінка самопочуття, а не медичне підтвердження безпеки.</p>
          <div className="card flush list inset"><Toggle label="Біль минув, я готовий повернутися" checked={ready} onChange={setReady} /></div>
          <button className="btn lime full" disabled={!ready} onClick={() => { update((d) => resumeAfterPain(d, ex.id)); setReady(false) }}>Повернути вправу (спершу легше)</button>
        </div>
      )}

      <Section title="Поточне навантаження">
        {s ? (
          <div className="card stack">
            {s.needsRecalibration && <p className="callout">Резинку змінено — потрібне нове калібрування. Доти вправа не входить у тренування.</p>}
            {!isLoadAllowed(ex, s.load) && <p className="callout">Цей варіант прибрано з програми. Історія збережена; відкалібруй доступний.</p>}
            {s.painReturn && <p className="callout">Повернення після болю: спершу полегшене тренування, без тестів.</p>}
            {s.provisional && <p className="callout">Попереднє калібрування (умови непридатні): воно не підвищує навантаження до придатного тесту.</p>}
            <LoadTag data={data} ex={ex} load={s.load} />
            {test && <p className="t-body num">Твій результат у тесті: <b>{fmtResult(test)}</b> · {fmtShort(test.date)}</p>}
            <p className="t-body num">Цілі на підходи: {s.targets.map((t) => fmtValue(t, ex.metric)).join(' / ')}{perSide}</p>
            {s.rampFactor != null && <p className="t-cap">Наступне тренування тимчасово легше (≈{Math.round(s.rampFactor * 100)}%).</p>}
            {!s.painHold && !s.painReturn && !s.needsRecalibration && <p className="t-cap">{due}</p>}
            {decision && <p className="why">{decision.text}</p>}
          </div>
        ) : <p className="t-body muted">Ще не відкалібровано — персональних цілей немає.</p>}
        {!s?.painHold && (!s?.painReturn || s.needsRecalibration || !isLoadAllowed(ex, s.load)) && <Link to={`/calibrate/${ex.id}`} className={`btn full ${s && !s.needsRecalibration ? 'ghost' : 'lime'}`} style={{ marginTop: 'var(--s3)' }}>{s ? 'Тест або перекалібрування' : 'Відкалібрувати'}</Link>}
      </Section>

      <Section title="Техніка">
        <ol className="steps">{guide.technique.map((t) => <li key={t}>{t}</li>)}</ol>
        {guide.safety.map((t) => <p key={t} className="callout">{t}</p>)}
      </Section>

      <Section title="М’язи">
        <p className="t-label">Основні</p>
        <div className="chips">{ex.primary.map((m) => <span key={m} className="chip muscle">{MUSCLE_LABEL[m]}</span>)}</div>
        {ex.secondary.length > 0 && <><p className="t-label" style={{ marginTop: 'var(--s3)' }}>Допоміжні</p>
          <div className="chips">{ex.secondary.map((m) => <span key={m} className="chip">{MUSCLE_LABEL[m]}</span>)}</div></>}
        <p className="t-cap" style={{ marginTop: 'var(--s3)' }}>{ex.equipment}. Діапазон {ex.range[0]}–{ex.range[1]}{ex.metric === 'seconds' ? ' с' : ' повторень'}{perSide}, {ex.sets} підходи, відпочинок ≈{ex.restSec} с.</p>
      </Section>

      {series.length > 0 && (
        <Section title="Мої результати" action={<Link to="/progress?tab=exercises" className="link">Графіки</Link>}>
          {series.map((r) => (
            <div key={r.key} className="card">
              <p className="item-title">{loadLabel(data, ex, r.load)}</p>
              <div className="records num">
                <p><span>Контрольний максимум{isUnilateral(ex.id, r.load) ? ', слабша рука' : ''}</span><b>{r.testBest ? fmtValue(r.testBest.value, ex.metric) : '—'}</b><small>{r.testBest ? fmtShort(r.testBest.date) : 'ще нема'}</small></p>
                <p><span>Робочий рекорд{isUnilateral(ex.id, r.load) ? ', слабша рука' : ''}</span><b>{r.workBest ? fmtValue(r.workBest.value, ex.metric) : '—'}</b><small>{r.workBest ? [fmtShort(r.workBest.date), r.workBest.note].filter(Boolean).join(' · ') : 'ще нема'}</small></p>
              </div>
            </div>
          ))}
        </Section>
      )}

      {calibrations.length > 0 && (
        <Section title="Історія тестів">
          <div className="card flush list">
            {calibrations.map((c) => (
              <Row key={c.id} title={`${fmtResult(c)} · ${KIND[c.testType]}`}
                sub={`${fmtDate(c.date)} · ${loadLabel(data, ex, c.load)}${c.technique === 'degraded' || !c.conditions.fullRom || !c.conditions.controlledTempo ? ' · техніка порушена' : ''}${!c.conditions.rested ? ' · без відпочинку' : ''}${exclusionOf(data, c) === 'blocked' ? ' · не в залік (біль)' : exclusionOf(data, c) === 'equipment' ? ' · стара гума' : ''}${c.notes ? ` · ${c.notes}` : ''}`} />
            ))}
          </div>
        </Section>
      )}
    </div>
  )
}
