import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import type { AppData, Exercise, Load } from '../../domain/types.ts'
import { variantOf } from '../../domain/load.ts'
import { bandOf, bandRange, loadLabel } from '../format.ts'
import { repo } from '../../app/store.ts'
import { IconBack, IconMinus, IconNext, IconPlus } from '../icons.tsx'
import { Link } from 'react-router-dom'

export function Header({ title, back, action }: { title: string; back?: string; action?: ReactNode }) {
  const nav = useNavigate()
  return (
    <header className="head">
      {back && <button className="icon-btn" onClick={() => nav(back)} aria-label="Назад"><IconBack size={22} /></button>}
      <h1 className={back ? 't-title grow' : 't-display grow'}>{title}</h1>
      {action}
    </header>
  )
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="section">
      <div className="section-title"><h2 className="t-title">{title}</h2>{action}</div>
      {children}
    </section>
  )
}

export function Row({ to, onClick, icon, title, sub, right }: { to?: string; onClick?: () => void; icon?: ReactNode; title: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  const body = (
    <>
      {icon}
      <span className="grow">
        <span className="item-title">{title}</span>
        {sub && <span className="item-sub">{sub}</span>}
      </span>
      {right}
      {(to || onClick) && <IconNext size={18} />}
    </>
  )
  if (to) return <Link to={to} className="item">{body}</Link>
  if (onClick) return <button className="item" onClick={onClick}>{body}</button>
  return <div className="item static">{body}</div>
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([k, text]) => <button key={k} role="radio" aria-checked={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{text}</button>)}
    </div>
  )
}

export function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="item toggle">
      <span className="grow"><span className="item-title">{label}</span>{hint && <span className="item-sub">{hint}</span>}</span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

/**
 * Другий тап подвійного натискання не повинен влучити в кнопку нового екрана на тому самому місці.
 * `screen` — ключ екрана; повертає обробник для контейнера кнопок.
 */
export function useArm(screen: string) {
  const shown = useRef({ screen, at: performance.now() })
  if (shown.current.screen !== screen) shown.current = { screen, at: performance.now() }
  return (e: MouseEvent) => { if (performance.now() - shown.current.at < 450) { e.stopPropagation(); e.preventDefault() } }
}

/** Велике число з кнопками − / + і прямим введенням. `null` — результат ще не введено. */
export function Stepper({ value, onChange, unit, step = 1, min = 0, max = 999 }: {
  value: number | null; onChange: (v: number) => void; unit: string; step?: number; min?: number; max?: number
}) {
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v)))
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <div className="stepper">
      <button type="button" className="step-btn alt" disabled={value == null} aria-label={`Менше на ${step}`} onClick={() => onChange(clamp((value ?? 0) - step))}><IconMinus size={28} /></button>
      <label className="step-val">
        <input inputMode="numeric" pattern="[0-9]*" aria-label={`Значення, ${unit}`} placeholder="—" value={draft ?? (value == null ? '' : String(value))}
          onFocus={(e) => { setDraft(value == null ? '' : String(value)); const el = e.target; requestAnimationFrame(() => el.select()) }}
          onChange={(e) => { const t = e.target.value.replace(/\D/g, '').slice(0, 3); setDraft(t); if (t) onChange(clamp(Number(t))) }}
          onBlur={() => setDraft(null)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
        <span>{unit}</span>
      </label>
      <button type="button" className="step-btn alt" aria-label={`Більше на ${step}`} onClick={() => onChange(clamp((value ?? 0) + step))}><IconPlus size={28} /></button>
    </div>
  )
}

export function Swatch({ color, size = 18 }: { color: string | null; size?: number }) {
  return <i className={`swatch ${color ? '' : 'none'}`} style={{ width: size, height: size, borderColor: color ?? undefined }} aria-hidden="true" />
}

/** Яке обладнання взяти: колір резинки користувача + назва, варіант, спосіб. */
export function LoadTag({ data, ex, load, big }: { data: AppData; ex: Exercise; load: Load; big?: boolean }) {
  const band = bandOf(data, load.bandId)
  const usesBand = variantOf(ex, load.variantId)?.usesBand ?? !!load.bandId
  return (
    <div className={`loadtag ${big ? 'big' : ''}`}>
      <Swatch color={usesBand ? band?.color ?? '#777777' : null} size={big ? 36 : 18} />
      <span>{loadLabel(data, ex, load)}{usesBand && bandRange(band) && <small>Заявлений опір {bandRange(band)}</small>}</span>
    </div>
  )
}

export function usePhotoUrl(id: string | null) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let alive = true, made: string | null = null
    setUrl(null)
    if (id) void repo.backend.getBlob(id).then((b) => { if (b && alive) { made = URL.createObjectURL(b); setUrl(made) } }).catch(() => {})
    return () => { alive = false; if (made) URL.revokeObjectURL(made) }
  }, [id])
  return url
}

/** Зменшити фото перед збереженням: менше місця, без метаданих камери. */
export async function shrinkImage(file: File, max = 1280): Promise<Blob> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Не вдалося обробити фото'))), 'image/jpeg', 0.85))
  } finally { URL.revokeObjectURL(url) }
}
