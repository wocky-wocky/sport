import { useState } from 'react'
import { Link } from 'react-router-dom'
import { EXERCISES, GROUP_LABEL, type Group } from '../data/exercises'
import { useStore } from '../store'
import { GroupIcon, IconNext } from '../ui/icons'

export default function Library() {
  const s = useStore()
  const [g, setG] = useState<Group | 'all'>('all')
  const list = EXERCISES.filter((e) => g === 'all' || e.group === g)
  return (
    <div className="page">
      <header className="head"><h1 className="t-display">Вправи</h1></header>
      <div className="seg" role="tablist" aria-label="Група м'язів">
        {(['all', 'push', 'pull', 'legs', 'core'] as const).map((k) => (
          <button key={k} role="tab" aria-selected={g === k} className={g === k ? 'on' : ''} onClick={() => setG(k)}>{k === 'all' ? 'Усі' : GROUP_LABEL[k]}</button>
        ))}
      </div>
      <div className="card flush list" style={{ marginTop: 'var(--s4)' }}>
        {list.map((e) => {
          const m = s.maxes[e.id]
          return (
            <Link key={e.id} to={`/exercise/${e.id}`} className="item">
              <span className="tile"><GroupIcon group={e.group} size={22} /></span>
              <span className="grow">
                <span className="item-title" style={{ display: 'block' }}>{e.name}</span>
                <span className="item-sub" style={{ display: 'block' }}>{e.muscles.slice(0, 2).join(' · ')}</span>
              </span>
              {m && <span className="t-cap num">макс {m.value}</span>}
              <IconNext size={18} />
            </Link>
          )
        })}
      </div>
    </div>
  )
}
