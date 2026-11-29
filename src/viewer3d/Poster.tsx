import { useState } from 'react'

/** Знімок аватара в початковій позі: показується миттєво, поки вантажиться й ініціалізується 3D. */
export default function Poster({ id, hidden }: { id: string; hidden?: boolean }) {
  const [ok, setOk] = useState(true)
  if (!ok) return null
  return (
    <img className={`v3-poster ${hidden ? 'gone' : ''}`} src={`${import.meta.env.BASE_URL}posters/${id}.webp`}
      alt="" decoding="async" fetchPriority="high" onError={() => setOk(false)} />
  )
}
