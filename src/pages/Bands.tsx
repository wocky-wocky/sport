import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import type { Band } from '../domain/types.ts'
import { bandInUse, moveBand, physicalChanged, removeBand, saveBand } from '../app/ops.ts'
import { repo, update, useData } from '../app/store.ts'
import { uid } from '../services/uid.ts'
import { bandSpecs } from '../ui/format.ts'
import { Header, Seg, shrinkImage, Swatch, Toggle, usePhotoUrl } from '../ui/components/common.tsx'
import { IconDown, IconNext, IconPlus, IconUp } from '../ui/icons.tsx'

export function Bands() {
  const data = useData()
  const list = data.bands.filter((b) => b.status !== 'archived')
  const archived = data.bands.filter((b) => b.status === 'archived')
  return (
    <div className="page">
      <Header title="Мої резинки" back="/settings" />
      <p className="t-cap">Порядок = складність: зверху найлегша. Колір виробника не визначає силу, тому впорядкуй сам. Опір — заявлений діапазон: він залежить від розтягу, це не стала вага.</p>
      {list.length > 0 && (
        <div className="card flush list">
          {list.map((b, i) => (
            <div key={b.id} className="item static">
              <Link to={`/bands/${b.id}`} className="row grow plain">
                <Swatch color={b.color} size={30} />
                <span className="grow"><span className="item-title">{b.name}</span>
                  {bandSpecs(b) && <span className="item-sub num">{bandSpecs(b)}</span>}
                  <span className="item-sub">рівень {i + 1} з {list.length}{b.status === 'unavailable' ? ' · недоступна' : ''}{b.condition === 'damaged' ? ' · пошкоджена' : b.condition === 'worn' ? ' · зношена' : ''}</span></span>
                <IconNext size={18} />
              </Link>
              <button className="icon-btn" disabled={i === 0} aria-label={`${b.name}: легша`} onClick={() => update((d) => moveBand(d, b.id, -1))}><IconUp size={20} /></button>
              <button className="icon-btn" disabled={i === list.length - 1} aria-label={`${b.name}: важча`} onClick={() => update((d) => moveBand(d, b.id, 1))}><IconDown size={20} /></button>
            </div>
          ))}
        </div>
      )}
      <Link to="/bands/new" className="btn lime full" style={{ marginTop: 'var(--s4)' }}><IconPlus />Додати резинку</Link>
      {archived.length > 0 && <p className="t-cap" style={{ marginTop: 'var(--s4)' }}>В архіві (лишаються в історії): {archived.map((b) => <Link key={b.id} to={`/bands/${b.id}`} className="link" style={{ marginRight: 12 }}>{b.name}</Link>)}</p>}
    </div>
  )
}

const CONDITION = [['unknown', 'Невідомо'], ['good', 'Добрий'], ['worn', 'Зношена'], ['damaged', 'Пошкоджена']] as const
const SWATCHES = ['#e5383b', '#f59f00', '#ffd43b', '#37b24d', '#228be6', '#7048e8', '#e64980', '#111111', '#f1f3f5', '#868e96']
const numOrNull = (s: string) => { const v = Number(s.replace(',', '.')); return s.trim() && Number.isFinite(v) && v >= 0 ? v : null }
const text = (v: number | null | undefined) => (v == null ? '' : String(v))

export function BandEdit() {
  const { id } = useParams()
  const data = useData()
  const existing = data.bands.find((b) => b.id === id)
  if (id !== 'new' && !existing) return <Navigate to="/bands" replace />
  return <BandForm key={id} band={existing} inUse={!!existing && bandInUse(data, existing.id)} />
}

function BandForm({ band, inUse }: { band?: Band; inUse: boolean }) {
  const nav = useNavigate()
  const [name, setName] = useState(band?.name ?? '')
  const [color, setColor] = useState(band?.color ?? '')
  const [maker, setMaker] = useState(band?.maker ?? '')
  const [length, setLength] = useState(text(band?.lengthCm))
  const [lengthKind, setLengthKind] = useState(band?.lengthKind ?? 'unknown')
  const [width, setWidth] = useState(text(band?.widthMm))
  const [thick, setThick] = useState(text(band?.thicknessMm))
  const [min, setMin] = useState(text(band?.resistance?.min))
  const [max, setMax] = useState(text(band?.resistance?.max))
  const [unit, setUnit] = useState<'kg' | 'lb'>(band?.resistance?.unit ?? 'kg')
  const [conditions, setConditions] = useState(band?.resistance?.conditions ?? '')
  const [available, setAvailable] = useState(band ? band.status === 'available' : true)
  const [condition, setCondition] = useState<Band['condition']>(band?.condition ?? 'unknown')
  /** Змінено відомі характеристики резинки з калібруваннями — треба спитати, чи це та сама гума. */
  const [ask, setAsk] = useState<Band | null>(null)
  const [photoId, setPhotoId] = useState(band?.photoId ?? null)
  const [notes, setNotes] = useState(band?.notes ?? '')
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const photo = usePhotoUrl(photoId)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return setError('Дай резинці назву.')
    if (!color) return setError('Вибери колір резинки.')
    const res = { min: numOrNull(min), max: numOrNull(max), unit, conditions: conditions.trim() }
    const next: Band = {
      id: band?.id ?? uid(), name: name.trim(), color, maker: maker.trim(), lengthCm: numOrNull(length), lengthKind,
      widthMm: numOrNull(width), thicknessMm: numOrNull(thick),
      resistance: res.min != null || res.max != null || res.conditions ? res : null,
      status: available ? 'available' : 'unavailable', condition, photoId, notes: notes.trim(), createdAt: band?.createdAt ?? new Date().toISOString(),
    }
    if (band && inUse && physicalChanged(band, next)) return setAsk(next)
    commit(next, false)
  }
  const commit = (next: Band, replaced: boolean) => {
    if (band?.photoId && band.photoId !== next.photoId) void repo.backend.deleteBlob(band.photoId)
    update((d) => saveBand(d, next, replaced))
    nav('/bands', { replace: true })
  }
  const pickPhoto = async (file?: File) => {
    if (!file) return
    try { const pid = uid(); await repo.backend.putBlob(pid, await shrinkImage(file, 800)); setPhotoId(pid) }
    catch (e) { setError(e instanceof Error ? e.message : 'Фото не збереглося.') }
  }
  const field = (label: string, value: string, set: (v: string) => void, props: object = {}) => (
    <label className="field grow">{label}<input value={value} onChange={(e) => set(e.target.value)} {...props} /></label>
  )
  const decimal = { inputMode: 'decimal' as const }

  return (
    <form className="page stack" onSubmit={submit}>
      <Header title={band ? band.name : 'Нова резинка'} back="/bands" />
      {field('Назва', name, setName, { maxLength: 40, placeholder: 'як ти її називаєш' })}
      <fieldset><legend className="t-label">Колір</legend>
        <div className="chips">
          {SWATCHES.map((c) => <button type="button" key={c} className={`colorpick ${color.toLowerCase() === c ? 'on' : ''}`} style={{ background: c }} aria-label={`Колір ${c}`} aria-pressed={color.toLowerCase() === c} onClick={() => setColor(c)} />)}
          <label className="colorpick custom" title="Інший колір"><input type="color" value={color || '#888888'} onChange={(e) => setColor(e.target.value)} aria-label="Інший колір" />+</label>
        </div>
      </fieldset>
      <Toggle label="Доступна зараз" checked={available} onChange={setAvailable} />
      <fieldset><legend className="t-label">Стан гуми</legend>
        <div className="chips">{CONDITION.map(([k, label]) => <button type="button" key={k} className={`chip-btn ${condition === k ? 'on' : ''}`} aria-pressed={condition === k} onClick={() => setCondition(k)}>{label}</button>)}</div>
        {condition === 'damaged' && <p className="callout">Пошкоджена резинка не входитиме в тренування: вона може розірватися.</p>}
      </fieldset>
      <p className="t-cap">Усе нижче необов’язкове. Невідоме залиш порожнім.</p>
      {field('Виробник', maker, setMaker)}
      <div className="row">{field('Довжина, см', length, setLength, decimal)}</div>
      <fieldset><legend className="t-label">Що виміряно</legend>
        <Seg label="Тип довжини" value={lengthKind} onChange={setLengthKind} options={[['unknown', 'Невідомо'], ['perimeter', 'Периметр'], ['half-loop', 'Складена']]} />
      </fieldset>
      <div className="row">{field('Ширина, мм', width, setWidth, decimal)}{field('Товщина, мм', thick, setThick, decimal)}</div>
      <fieldset><legend className="t-label">Заявлений опір</legend>
        <div className="row">{field('Від', min, setMin, decimal)}{field('До', max, setMax, decimal)}</div>
        <Seg label="Одиниці" value={unit} onChange={setUnit} options={[['kg', 'кг'], ['lb', 'lb']]} />
        {field('За яких умов виміряно', conditions, setConditions, { placeholder: 'напр. розтяг до 2×' })}
        <p className="t-cap">Опір гуми змінюється протягом руху — це довідка, а не точна вага.</p>
      </fieldset>
      {photo && <img src={photo} alt={`Фото: ${name}`} className="bandphoto" />}
      <label className="btn ghost full">{photoId ? 'Замінити фото' : 'Додати фото'}<input type="file" accept="image/*" hidden onChange={(e) => void pickPhoto(e.target.files?.[0])} /></label>
      {photoId && <button type="button" className="btn text full" onClick={() => setPhotoId(null)}>Прибрати фото</button>}
      {field('Примітки', notes, setNotes, { maxLength: 300 })}
      {error && <p className="callout" role="alert">{error}</p>}
      {ask ? (
        <div className="card stack" role="alertdialog" aria-label="Характеристики змінено">
          <p className="item-title">Ти змінив характеристики резинки, з якою є калібрування. Що сталося?</p>
          <button type="button" className="btn lime full" onClick={() => commit(ask, false)}>Та сама гума — лише уточнив дані</button>
          <button type="button" className="btn ghost full" onClick={() => commit(ask, true)}>Це інша гума — калібрувати заново</button>
          <button type="button" className="btn text full" onClick={() => setAsk(null)}>Скасувати</button>
        </div>
      ) : <button type="submit" className="btn lime full xl">Зберегти</button>}
      {band && band.status !== 'archived' && (
        <button type="button" className="btn text danger full" onClick={() => { if (!confirm) return setConfirm(true); if (!inUse && band.photoId) void repo.backend.deleteBlob(band.photoId); update((d) => removeBand(d, band.id)); nav('/bands', { replace: true }) }}>
          {confirm ? (inUse ? 'Підтвердити: в архів' : 'Підтвердити видалення') : inUse ? 'В архів (історія збережеться)' : 'Видалити'}
        </button>
      )}
    </form>
  )
}
