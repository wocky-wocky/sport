import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { BANDS, EXERCISES, GROUP_LABEL, bandLabel, type BandId } from '../data/exercises'
import { actions, useStore } from '../store'
import Stepper from '../ui/Stepper'
import { IconCheck, IconClose } from '../ui/icons'

/** Покроковий тест максимуму: одна вправа на екран, великий степер, один тап «далі». */
export default function Test() {
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const s = useStore()
  const only = sp.get('ex')
  const list = useMemo(() => (only ? EXERCISES.filter((e) => e.id === only) : EXERCISES), [only])
  const [i, setI] = useState(0)
  const [saved, setSaved] = useState(0)
  const ex = list[i]
  const prev = ex ? s.maxes[ex.id] : undefined
  const defaultVal = ex?.metric === 'seconds' ? 30 : 10
  const [val, setVal] = useState(prev?.value ?? defaultVal)
  const [band, setBand] = useState<BandId>(prev?.band ?? 'medium')

  const go = (didSave: boolean) => {
    if (didSave) { actions.setMax(ex.id, val, ex.band ? band : 'none'); setSaved((n) => n + 1) }
    const n = list[i + 1]
    if (n) { setI(i + 1); const p = s.maxes[n.id]; setVal(p?.value ?? (n.metric === 'seconds' ? 30 : 10)); setBand(p?.band ?? 'medium') }
    else setI(list.length)
  }
  const exit = () => nav(only ? `/exercise/${only}` : '/progress', { replace: true })

  if (!ex) {
    return (
      <div className="session">
        <div className="session-body">
          <div className="done-badge"><IconCheck size={44} /></div>
          <h1 className="t-display" style={{ textAlign: 'center' }}>{saved ? 'Рівень визначено' : 'Нічого не змінено'}</h1>
          <p className="t-body" style={{ textAlign: 'center', color: 'var(--text-2)', margin: 'var(--s3) 0 0' }}>
            {saved ? `Збережено вправ: ${saved}. Цілі на тренування вже перераховано.` : 'Можна повернутись пізніше.'}
          </p>
        </div>
        <div className="session-foot"><button className="btn lime full" onClick={() => nav('/', { replace: true })}>До тренування</button></div>
      </div>
    )
  }

  const seconds = ex.metric === 'seconds'
  return (
    <div className="session" role="dialog" aria-label="Тест максимуму">
      <div className="session-top">
        <button className="icon-btn" onClick={exit} aria-label="Закрити"><IconClose size={22} /></button>
        <div className="segbar" aria-label={`Вправа ${i + 1} з ${list.length}`}>
          {list.map((e, k) => <i key={e.id} className={k < i ? 'done' : k === i ? 'cur' : ''} />)}
        </div>
      </div>

      <div className="session-body" key={ex.id}>
        <div className="t-label">Тест {i + 1} з {list.length} · {GROUP_LABEL[ex.group]}</div>
        <h1 className="t-display" style={{ fontSize: 28, margin: 'var(--s2) 0 var(--s3)' }}>{ex.name}</h1>
        <p className="t-body" style={{ margin: 0, color: 'var(--text-2)' }}>
          {seconds ? 'Тримай позицію до відмови.' : 'Роби повторення до відмови, з чистою технікою.'} Відпочинь 3–5 хвилин перед наступною вправою.
        </p>

        <div className="card" style={{ marginTop: 'var(--s5)' }}>
          <Stepper value={val} onChange={setVal} unit={seconds ? 'секунд' : 'повторів'} step={seconds ? 5 : 1} bigStep={seconds ? 15 : 5} />
        </div>

        {ex.band && (
          <section style={{ marginTop: 'var(--s5)' }}>
            <div className="t-label" style={{ marginBottom: 'var(--s2)' }}>Резинка</div>
            <div className="seg" role="radiogroup" aria-label="Опір резинки" style={{ flexWrap: 'wrap', borderRadius: 24 }}>
              {BANDS.filter((b) => b.id !== 'none').map((b) => (
                <button key={b.id} role="radio" aria-checked={band === b.id} className={band === b.id ? 'on' : ''} style={{ flex: '1 1 40%' }} onClick={() => setBand(b.id)}>{bandLabel(b.id)}</button>
              ))}
            </div>
          </section>
        )}
      </div>

      <div className="session-foot row">
        {list.length > 1 && <button className="btn ghost" onClick={() => go(false)}>Пропустити</button>}
        <button className="btn lime grow" onClick={() => go(true)}>{i + 1 === list.length ? 'Зберегти й завершити' : 'Зберегти й далі'}</button>
      </div>
    </div>
  )
}
