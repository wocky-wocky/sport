import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { AppData, HistoryEntry, Measurement, PhotoView } from '../domain/types.ts'
import { DAY_LABEL, EXERCISES, findExercise, MUSCLE_LABEL, RETIRED_EXERCISES } from '../domain/catalog.ts'
import { addDays, toDay } from '../domain/dates.ts'
import { exerciseSeries, loadHistory, muscleLoad, summary } from '../engine/stats.ts'
import { isComplete, isPerformed, isUnilateral } from '../domain/sides.ts'
import { reminders, saveMeasurement } from '../app/ops.ts'
import { repo, update, useData } from '../app/store.ts'
import { uid } from '../services/uid.ts'
import { bandName, count, fmtDate, fmtResults, fmtShort, fmtValue, loadLabel, minutes, SETS } from '../ui/format.ts'
import { Header, Row, Section, Seg, shrinkImage, usePhotoUrl } from '../ui/components/common.tsx'
import Chart from '../ui/components/Chart.tsx'
import MuscleMap from '../ui/components/MuscleMap.tsx'

const TABS = [['overview', 'Огляд'], ['exercises', 'Вправи'], ['body', 'Тіло'], ['muscles', 'М’язи']] as const
type Tab = (typeof TABS)[number][0]

export default function Progress() {
  const data = useData()
  const [sp, setSp] = useSearchParams()
  const tab = (TABS.find(([k]) => k === sp.get('tab'))?.[0] ?? 'overview') as Tab
  return (
    <div className="page">
      <Header title="Прогрес" />
      <Seg label="Розділ" value={tab} onChange={(t) => setSp({ tab: t }, { replace: true })} options={TABS.map(([k, v]) => [k, v])} />
      {tab === 'overview' && <Overview data={data} />}
      {tab === 'exercises' && <ByExercise data={data} />}
      {tab === 'body' && <BodyTab data={data} />}
      {tab === 'muscles' && <Muscles data={data} />}
    </div>
  )
}

const exName = (id: string) => findExercise(id)?.name ?? RETIRED_EXERCISES[id] ?? id

function Overview({ data }: { data: AppData }) {
  const s = summary(data, toDay())
  const history = [...data.history].reverse()
  const [shown, setShown] = useState(10)
  const [open, setOpen] = useState<string | null>(null)
  return (
    <>
      <div className="card stats" style={{ marginTop: 'var(--s4)' }}>
        <div className="stat"><b>{s.week}</b><span>цього тижня</span></div>
        <div className="stat"><b>{s.month}</b><span>цього місяця</span></div>
        <div className="stat"><b>{s.regularity == null ? '—' : `${s.regularity}%`}</b><span>регулярність, 4 тиж.</span></div>
      </div>
      <p className="t-cap" style={{ marginTop: 'var(--s2)' }}>За місяць: {count(s.monthSets, SETS)}, {s.monthMinutes} хв.</p>
      <Section title="Історія">
        {!history.length && <p className="t-body muted">Тут з’являться завершені тренування.</p>}
        <div className="card flush list">
          {history.slice(0, shown).map((h) => (
            <div key={h.id}>
              <Row onClick={() => setOpen(open === h.id ? null : h.id)} title={`${fmtDate(h.date)} · ${h.type === 'legacy' ? 'попередня версія' : DAY_LABEL[h.type]}`}
                sub={`${count(h.sets.filter(isComplete).length, SETS)}${h.durationSec ? ` · ${minutes(h.durationSec)} хв` : ''}${h.status === 'partial' ? ' · частково' : ''}${h.mode === 'short' ? ' · скорочене' : ''}`} />
              {open === h.id && <Detail data={data} h={h} />}
            </div>
          ))}
        </div>
        {history.length > shown && <button className="btn ghost full" style={{ marginTop: 'var(--s3)' }} onClick={() => setShown(shown + 20)}>Показати ще</button>}
      </Section>
    </>
  )
}

function Detail({ data, h }: { data: AppData; h: HistoryEntry }) {
  const ids = [...new Set([...h.sets.map((s) => s.exerciseId as string), ...h.items.map((i) => i.exerciseId)])]
  return (
    <div className="detail">
      {ids.map((id) => {
        const sets = h.sets.filter((s) => s.exerciseId === id)
        const ex = findExercise(id)
        const rest = sets.flatMap((s) => (s.restSec == null ? [] : [s.restSec]))
        return (
          <div key={id}>
            <p className="item-title">{exName(id)}</p>
            <p className="item-sub num">{sets.some(isPerformed) ? fmtResults(sets) : 'пропущено'}</p>
            {sets[0] && <p className="item-sub">{ex && h.type !== 'legacy' ? loadLabel(data, ex, sets[0].load) : bandName(data, sets[0].load.bandId)}{rest.length ? ` · відпочинок ${rest.join(', ')} с` : ''}</p>}
            {data.decisions.filter((d) => d.workoutId === h.id && d.exerciseId === id).map((d) => <p key={d.id} className="why">{d.text}</p>)}
          </div>
        )
      })}
    </div>
  )
}

function Values({ points, unit }: { points: { date: string; value: number; note?: string }[]; unit: string }) {
  return <p className="values num">{points.slice(-4).reverse().map((p) => <span key={p.date}>{fmtShort(p.date)}: <b>{p.value}{unit}</b>{p.note ? ` (${p.note})` : ''}</span>)}</p>
}

function ByExercise({ data }: { data: AppData }) {
  const withData = EXERCISES.filter((e) => data.calibrations.some((c) => c.exerciseId === e.id) || data.history.some((h) => h.sets.some((s) => s.exerciseId === e.id)))
  const [pick, setPick] = useState<string>('')
  const ex = withData.find((e) => e.id === pick) ?? withData[0]
  if (!ex) return <p className="t-body muted" style={{ marginTop: 'var(--s4)' }}>Графіки з’являться після калібрування чи тренування.</p>
  const series = exerciseSeries(data, ex.id)
  const loads = loadHistory(data, ex.id)
  const decisions = data.decisions.filter((d) => d.exerciseId === ex.id).reverse().slice(0, 8)
  const legacy = data.legacy?.maxes ?? []
  const hold = ex.metric === 'seconds'
  const unit = hold ? 'с' : ''
  return (
    <>
      <label className="field" style={{ marginTop: 'var(--s4)' }}>Вправа
        <select value={ex.id} onChange={(e) => setPick(e.target.value)}>{withData.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
      </label>
      <p className="t-cap" style={{ marginTop: 'var(--s2)' }}>Кожна картка — одна резинка й спосіб кріплення. Результати між картками не порівнюються.</p>
      {([['tests', 'Контрольні максимуми'], ['work', hold ? 'Тривалість утримання в тренуваннях' : 'Робочі повторення']] as const).map(([kind, title]) => {
        const shown = series.filter((r) => r[kind].length)
        return shown.length > 0 && (
          <Section key={kind} title={title}>
            {shown.map((r) => {
              const record = kind === 'tests' ? r.testBest : r.workBest
              return (
                <div key={r.key} className="card chartcard">
                  <p className="item-title">{loadLabel(data, ex, r.load)}</p>
                  <p className="item-sub num">{record ? `${kind === 'tests' ? 'Максимум' : 'Рекорд'}${isUnilateral(ex.id, r.load) ? ' (слабша рука)' : ''}: ${fmtValue(record.value, ex.metric)}, ${fmtShort(record.date)}` : 'Залікових результатів ще нема'}</p>
                  <Chart points={r[kind]} unit={unit} label={title} />
                  <Values points={r[kind]} unit={unit && ` ${unit}`} />
                </div>
              )
            })}
          </Section>
        )
      })}
      {loads.length > 0 && <Section title="Зміни резинок і варіантів"><div className="card flush list">
        {[...loads].reverse().map((l, i) => <Row key={`${l.date}${i}`} title={loadLabel(data, ex, l.load)} sub={`з ${fmtDate(l.date)}`} />)}
      </div></Section>}
      {decisions.length > 0 && <Section title="Рішення алгоритму"><div className="card flush list">
        {decisions.map((d) => <Row key={d.id} title={<span className="why">{d.text}</span>} sub={`${fmtDate(d.date)}${d.detail ? ` · ${d.detail}` : ''}`} />)}
      </div></Section>}
      {legacy.length > 0 && <Section title="Максимуми з попередньої версії"><div className="card flush list">
        {legacy.map((m) => <Row key={m.exerciseId} title={exName(m.exerciseId)} sub={fmtDate(m.date)} right={<span className="chip num">{m.value}</span>} />)}
      </div></Section>}
    </>
  )
}

const FIELDS = [['weightKg', 'Вага', 'кг'], ['waistCm', 'Талія', 'см'], ['chestCm', 'Груди', 'см'], ['armCm', 'Рука', 'см'], ['hipsCm', 'Стегна', 'см']] as const
const VIEWS: [PhotoView, string][] = [['front', 'Спереду'], ['side', 'Збоку'], ['back', 'Ззаду']]
const parse = (s: string | undefined) => { const v = Number((s ?? '').replace(',', '.')); return s?.trim() && Number.isFinite(v) && v >= 0 ? v : null }

function BodyTab({ data }: { data: AppData }) {
  const today = toDay()
  const remind = reminders(data, today)
  const [form, setForm] = useState<Record<string, string>>({})
  const [extra, setExtra] = useState({ name: '', value: '', unit: 'см' })
  const [date, setDate] = useState(today)
  const current = data.measurements.find((m) => m.date === date)
  const save = () => {
    const custom = [...(current?.custom ?? [])]
    const v = parse(extra.value)
    if (extra.name.trim() && v != null) custom.push({ name: extra.name.trim(), value: v, unit: extra.unit })
    const m: Measurement = { id: current?.id ?? uid(), date, weightKg: null, waistCm: null, chestCm: null, armCm: null, hipsCm: null, custom }
    for (const [k] of FIELDS) m[k] = parse(form[k]) ?? current?.[k] ?? null
    if (FIELDS.every(([k]) => m[k] == null) && !custom.length) return
    update((d) => saveMeasurement(d, m)); setForm({}); setExtra({ name: '', value: '', unit: 'см' })
  }
  const customNames = [...new Set(data.measurements.flatMap((m) => m.custom.map((c) => c.name)))]
  return (
    <>
      <Section title="Заміри">
        {remind.measurements && <p className="callout">Можна зробити заміри (раз на два тижні). Це необов’язково.</p>}
        <div className="card stack">
          <label className="field">Дата<input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
          <div className="grid2">
            {FIELDS.map(([k, label, unit]) => <label key={k} className="field">{label}, {unit}<input inputMode="decimal" value={form[k] ?? ''} placeholder={current?.[k]?.toString() ?? ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></label>)}
          </div>
          <div className="row">
            <label className="field grow">Інший замір<input value={extra.name} onChange={(e) => setExtra({ ...extra, name: e.target.value })} placeholder="напр. литка" /></label>
            <label className="field" style={{ width: 90 }}>Значення<input inputMode="decimal" value={extra.value} onChange={(e) => setExtra({ ...extra, value: e.target.value })} /></label>
            <label className="field" style={{ width: 70 }}>Од.<input value={extra.unit} onChange={(e) => setExtra({ ...extra, unit: e.target.value })} /></label>
          </div>
          <button className="btn lime full" onClick={save}>Зберегти заміри</button>
        </div>
        {[...FIELDS.map(([k, label, unit]) => ({ label, unit, points: data.measurements.flatMap((m) => (m[k] == null ? [] : [{ date: m.date, value: m[k]! }])) })),
          ...customNames.map((name) => ({ label: name, unit: data.measurements.flatMap((m) => m.custom).find((c) => c.name === name)!.unit, points: data.measurements.flatMap((m) => m.custom.filter((c) => c.name === name).map((c) => ({ date: m.date, value: c.value }))) }))]
          .filter((c) => c.points.length).map((c) => (
            <div key={c.label} className="card" style={{ marginTop: 'var(--s3)' }}><p className="item-title">{c.label}</p><Chart points={c.points} unit={c.unit} label={c.label} /></div>
          ))}
        {data.measurements.length > 0 && <button className="btn text full" onClick={() => { if (window.confirm('Видалити останній запис замірів?')) update((d) => ({ ...d, measurements: d.measurements.slice(0, -1) })) }}>Видалити останній запис</button>}
      </Section>
      <Photos data={data} remind={remind.photos} />
    </>
  )
}

function Photos({ data, remind }: { data: AppData; remind: boolean }) {
  const [view, setView] = useState<PhotoView>('front')
  const [error, setError] = useState('')
  const list = data.photos.filter((p) => p.view === view).sort((a, b) => a.date.localeCompare(b.date))
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const first = list.find((p) => p.id === a) ?? list[0]
  const last = list.find((p) => p.id === b) ?? list[list.length - 1]
  const add = async (file?: File) => {
    if (!file) return
    setError('')
    try {
      const id = uid()
      await repo.backend.putBlob(id, await shrinkImage(file))
      update((d) => ({ ...d, photos: [...d.photos, { id, date: toDay(), view }] }))
    } catch (e) { setError(e instanceof Error ? e.message : 'Фото не збереглося: можливо, бракує місця.') }
  }
  const remove = (id: string) => {
    if (!window.confirm('Видалити це фото?')) return
    update((d) => ({ ...d, photos: d.photos.filter((p) => p.id !== id) }))
    void repo.backend.deleteBlob(id)
  }
  return (
    <Section title="Фото прогресу">
      {remind && <p className="callout">Можна зробити фото (раз на місяць). Це необов’язково.</p>}
      <p className="t-cap">Фото лишаються лише на цьому пристрої й нікуди не надсилаються.</p>
      <Seg label="Ракурс" value={view} onChange={(v) => { setView(v); setA(''); setB('') }} options={VIEWS} />
      <label className="btn ghost full" style={{ marginTop: 'var(--s3)' }}>Додати фото<input type="file" accept="image/*" hidden onChange={(e) => { void add(e.target.files?.[0]); e.target.value = '' }} /></label>
      {error && <p className="callout" role="alert">{error}</p>}
      {first && last && (
        <div className="compare">
          {[[first, setA], [last, setB]].map(([p, set], i) => {
            const photo = p as typeof first
            return (
              <figure key={i}>
                <Photo id={photo.id} alt={`Фото ${fmtDate(photo.date)}`} />
                <select aria-label={i ? 'Друга дата' : 'Перша дата'} value={photo.id} onChange={(e) => (set as (v: string) => void)(e.target.value)}>
                  {list.map((x) => <option key={x.id} value={x.id}>{fmtDate(x.date)}</option>)}
                </select>
                <button className="btn text" onClick={() => remove(photo.id)}>Видалити</button>
              </figure>
            )
          })}
        </div>
      )}
    </Section>
  )
}

function Photo({ id, alt }: { id: string; alt: string }) {
  const url = usePhotoUrl(id)
  return url ? <img src={url} alt={alt} /> : <div className="placeholder-media compact">немає файлу</div>
}

function Muscles({ data }: { data: AppData }) {
  const [days, setDays] = useState<'7' | '28'>('7')
  const today = toDay()
  const load = muscleLoad(data, addDays(today, -(Number(days) - 1)), today)
  const rows = (Object.entries(load) as [keyof typeof MUSCLE_LABEL, number][]).sort((a, b) => b[1] - a[1])
  return (
    <div style={{ marginTop: 'var(--s4)' }}>
      <Seg label="Період" value={days} onChange={setDays} options={[['7', '7 днів'], ['28', '28 днів']]} />
      <div className="card" style={{ marginTop: 'var(--s3)' }}><MuscleMap load={load} /></div>
      <p className="t-cap" style={{ marginTop: 'var(--s2)' }}>Приблизна карта: виконаний підхід дає 1 основним м’язам і 0,5 допоміжним. Це не вимірювання відновлення, росту чи стану м’язів.</p>
      {rows.length ? <div className="card flush list" style={{ marginTop: 'var(--s3)' }}>
        {rows.map(([m, v]) => <Row key={m} title={MUSCLE_LABEL[m]} right={<span className="chip num">{v}</span>} />)}
      </div> : <p className="t-body muted">За цей період виконаних підходів немає.</p>}
    </div>
  )
}
