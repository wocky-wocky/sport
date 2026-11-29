import type { BufferAttribute } from 'three'

export type MuscleId =
  | 'biceps' | 'triceps' | 'deltoids' | 'forearms' | 'chest' | 'abs'
  | 'lats' | 'traps' | 'rhomboids' | 'reardelts' | 'lowerback' | 'glutes' | 'quads' | 'hamstrings' | 'calves'

export const MUSCLE_LABEL: Record<MuscleId, string> = {
  biceps: 'біцепс', triceps: 'трицепс', deltoids: 'дельти', forearms: 'передпліччя',
  chest: 'груди', abs: 'прес', lats: 'широчайші', traps: 'трапеції', rhomboids: 'ромбоподібні', reardelts: 'задня дельта',
  lowerback: 'низ спини', glutes: 'сідниці', quads: 'квадріцепс', hamstrings: 'задня поверхня стегна', calves: 'литки',
}

/**
 * Зони м'язів — м'які еліпсоїди у координатах моделі в T-позі
 * (X — вбік, Y — вгору, Z — вперед). Це НАБЛИЖЕННЯ для підсвічування, а не анатомічно
 * точна розмітка м'язових волокон. mirror: дзеркалити по X (парні м'язи).
 */
interface Region { c: [number, number, number]; r: [number, number, number]; mirror: boolean }
const REGIONS: Record<MuscleId, Region> = {
  biceps:     { c: [0.345, 1.455, -0.005], r: [0.115, 0.085, 0.065], mirror: true },
  triceps:    { c: [0.345, 1.455, -0.145], r: [0.115, 0.085, 0.065], mirror: true },
  deltoids:   { c: [0.25, 1.46, -0.07],    r: [0.095, 0.115, 0.135], mirror: true },
  forearms:   { c: [0.58, 1.455, -0.075],  r: [0.13, 0.08, 0.1],     mirror: true },
  chest:      { c: [0.085, 1.37, 0.12],    r: [0.115, 0.095, 0.085], mirror: true },
  abs:        { c: [0.0, 1.13, 0.13],      r: [0.115, 0.19, 0.08],   mirror: false },
  lats:       { c: [0.16, 1.2, -0.15],     r: [0.13, 0.17, 0.08],    mirror: true },
  rhomboids:  { c: [0.07, 1.36, -0.15],    r: [0.1, 0.1, 0.07],      mirror: true },
  reardelts:  { c: [0.25, 1.44, -0.15],    r: [0.075, 0.08, 0.06],   mirror: true },
  traps:      { c: [0.0, 1.52, -0.13],     r: [0.16, 0.1, 0.08],     mirror: false },
  lowerback:  { c: [0.0, 1.05, -0.15],    r: [0.13, 0.1, 0.07],     mirror: false },
  glutes:     { c: [0.085, 0.93, -0.15],   r: [0.1, 0.1, 0.09],      mirror: true },
  quads:      { c: [0.115, 0.74, 0.08],    r: [0.1, 0.24, 0.1],      mirror: true },
  hamstrings: { c: [0.115, 0.74, -0.13],   r: [0.1, 0.24, 0.09],     mirror: true },
  calves:     { c: [0.115, 0.36, -0.12],   r: [0.08, 0.15, 0.08],    mirror: true },
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

const cache = new WeakMap<BufferAttribute, Partial<Record<MuscleId, Float32Array>>>()

/** Маска 0..1 для кожної вершини (кешується на геометрію). */
export function muscleMask(pos: BufferAttribute, id: MuscleId): Float32Array {
  let per = cache.get(pos)
  if (!per) cache.set(pos, (per = {}))
  if (per[id]) return per[id]!
  const { c, r, mirror } = REGIONS[id]
  const out = new Float32Array(pos.count)
  for (let i = 0; i < pos.count; i++) {
    const x = mirror ? Math.abs(pos.getX(i)) : pos.getX(i)
    const dx = (x - c[0]) / r[0], dy = (pos.getY(i) - c[1]) / r[1], dz = (pos.getZ(i) - c[2]) / r[2]
    out[i] = 1 - smooth(0.55, 1.0, Math.sqrt(dx * dx + dy * dy + dz * dz))
  }
  return (per[id] = out)
}
