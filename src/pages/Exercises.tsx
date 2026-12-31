import { useState } from 'react'
import { DAY_LABEL, EXERCISES, MUSCLE_LABEL } from '../domain/catalog.ts'
import { useData } from '../app/store.ts'
import { bandOf, fmtValue } from '../ui/format.ts'
import { Header, Row, Seg, Swatch } from '../ui/components/common.tsx'
import { MediaThumb } from '../media/ExerciseMedia.tsx'

export default function Exercises() {
  const data = useData()
  const [day, setDay] = useState<'all' | 'upper' | 'lower'>('all')
  return (
    <div className="page">
      <Header title="Вправи" />
      <Seg label="Частина тіла" value={day} onChange={setDay} options={[['all', 'Усі'], ['upper', 'Верх'], ['lower', 'Низ']]} />
      <div className="card flush list" style={{ marginTop: 'var(--s4)' }}>
        {EXERCISES.filter((e) => day === 'all' || e.day === day).map((ex) => {
          const s = data.exercises[ex.id]
          const test = s && data.calibrations.find((c) => c.id === s.calibrationId)
          return (
            <Row key={ex.id} to={`/exercise/${ex.id}`}
              icon={<><MediaThumb ex={ex} state={s} /><Swatch color={s?.load.bandId ? bandOf(data, s.load.bandId)?.color ?? null : null} size={28} /></>}
              title={ex.name} sub={`${ex.primary.map((m) => MUSCLE_LABEL[m]).join(', ')} · ${DAY_LABEL[ex.day].toLowerCase()}`}
              right={s && <span className="t-cap num exmax">{test && <b>тест {fmtValue(test.value, ex.metric)}</b>}<span>ціль {fmtValue(s.targets[0], ex.metric)}</span></span>} />
          )
        })}
      </div>
    </div>
  )
}
