import { IconMinus, IconPlus } from './icons'

/** Велике число з кнопками − / +: основний спосіб ввести повтори великим пальцем. */
export default function Stepper({ value, onChange, unit, step = 1, bigStep, min = 0, max = 999 }: {
  value: number; onChange: (v: number) => void; unit: string; step?: number; bigStep?: number; min?: number; max?: number
}) {
  const set = (v: number) => onChange(Math.min(max, Math.max(min, v)))
  return (
    <div>
      <div className="stepper">
        <button className="step-btn alt" aria-label={`Менше на ${step}`} onClick={() => set(value - step)}><IconMinus size={28} /></button>
        <div className="step-val" aria-live="polite"><b>{value}</b><span>{unit}</span></div>
        <button className="step-btn" aria-label={`Більше на ${step}`} onClick={() => set(value + step)}><IconPlus size={28} /></button>
      </div>
      {bigStep ? (
        <div className="row" style={{ justifyContent: 'center', marginTop: 'var(--s4)' }}>
          <button className="btn ghost sm" onClick={() => set(value - bigStep)}>−{bigStep}</button>
          <button className="btn ghost sm" onClick={() => set(value + bigStep)}>+{bigStep}</button>
        </div>
      ) : null}
    </div>
  )
}
