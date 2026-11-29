import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, Quaternion, Vector3 } from 'three'
import type { BandSpec } from './exercises3d'
import type { BodyCollider } from './bodycollider'
import type { Rig } from './rig'

const BAND_R = 0.012
/** Відстань від поверхні сфер колайдера до центру резинки: радіус резинки + запас на дискретність (≈ 4 мм). */
const CONTACT_R = BAND_R + 0.004
const G = 9.81
const DAMP = 0.985          // загасання швидкості за крок (внутрішнє тертя гуми): без дрижання на слабині
const SUB = 2, ITER = 14    // підкроки на кадр і ітерації розв'язання зв'язків на підкрок
/** Максимальне вкорочення ланки за одну ітерацію (м). Сильно розтягнута резинка інакше за раз зсувала б частинки на десятки см
 *  і вони перестрибували б через шар колайдера (тунелювання крізь тіло). */
const MAX_PULL = 0.006
/** Тертя об шкіру/підлогу: частка дотичного (відносно поверхні) зміщення за підкрок, що гаситься на контакті. На контакті резинку
 *  ще й несе разом із поверхнею, на якій вона лежить. Без цього петля через спину чи над колінами сповзає під вагою й натягом. */
const FRICTION = 0.9
const polyLen = (a: Vector3[]) => a.reduce((acc, p, i) => (i ? acc + p.distanceTo(a[i - 1]) : 0), 0)

/** Ланцюжок частинок = ділянка резинки між закріпленими точками (або замкнена петля). */
interface Rope {
  p: Vector3[]; q: Vector3[]; seg: number; closed: boolean; a0: Vector3; b0: Vector3
  /** чи частинка торкається тіла/підлоги (з минулого проходу колізій) і нормаль контакту: потрібні для тертя */
  ct: boolean[]; cn: Vector3[]
  /** положення на початку підкроку й індекс сфери, на якій лежить частинка (-1 — підлога/нічого) */
  p0: Vector3[]; cs: number[]
}

/**
 * Резинка як ФІЗИЧНИЙ об'єкт (position based dynamics):
 *  - частинки з інерцією й вагою, провисають під власною вагою, коли резинка послаблена;
 *  - зв'язки між сусідніми частинками працюють лише на розтяг (гума не штовхається при стисненні), тому на слабині лежить
 *    дугою, а при натягу рівномірно розтягується: довжина ланки у спокої = 93% початкової (запас натягу);
 *  - колізії з тілом (хмара сфер по сітці аватара, див. BodyCollider) і з підлогою, з «тертям» (на контакті швидкість гаситься);
 *  - кінці прикріплені до рук/стоп/якоря (кінематично), обмотка навколо кулака рухається разом з кистю.
 * Це наближення (не повноцінний FEM), але резинка має вагу, натяг, провисання й не проходить крізь тіло.
 */
export class BandPath {
  private ropes = new Map<string, Rope>()
  /** довжина «еластичної» частини (без обмоток навколо кистей) — від неї рахується розтяг */
  elastic = 0
  /** та сама частина у стані спокою (природна довжина резинки): розтяг = elastic / restLength */
  restLength = 0
  /** замкнена петля (без кінців) */
  closed = false
  /** @param rest природна довжина кожної ділянки (з калібрування: найкоротше положення за цикл × 0.95) */
  constructor(private spec: BandSpec, private col: BodyCollider | null = null, private rest: Record<string, number> | null = null) { this.closed = spec.anchor === 'knee-loop' }

  /** Поточні довжини ділянок (для калібрування). */
  lengths(): Record<string, number> {
    const out: Record<string, number> = {}
    for (const [k, r] of this.ropes) out[k] = polyLen(r.closed ? [...r.p, r.p[0]] : r.p)
    return out
  }

  reset() { this.ropes.clear() }

  /**
   * Обмотка резинки навколо кисті: еліптична спіраль у площині, перпендикулярній до долоні
   * (зап'ястя → кісточки пальців). Вихід резинки — точка кільця, найближча до `target`.
   */
  private wrist(rig: Rig, side: 'l' | 'r', target: Vector3) {
    const bone = (n: string) => rig.bones.get(n)!.obj
    const hand = bone(`hand_${side}`), mcp = bone(`middle_01_${side}`)
    const wp = hand.getWorldPosition(new Vector3()), mp = mcp.getWorldPosition(new Vector3())
    const d = mp.clone().sub(wp)
    const len = d.length(); d.divideScalar(len)
    // напрям до долоні: локальна вісь X кисті (ліва) / −X (права)
    const qh = hand.getWorldQuaternion(new Quaternion())
    const n = new Vector3(side === 'l' ? 1 : -1, 0, 0).applyQuaternion(qh)
    n.addScaledVector(d, -n.dot(d)).normalize()
    const v = new Vector3().crossVectors(d, n).normalize()
    const c = wp.clone().addScaledVector(d, len * 0.85).addScaledVector(n, 0.008)   // кулак: ~85% довжини від зап'ястя
    const ring = (th: number, adv: number) =>
      // Кільце облягає долоню: ззаду — по тильній стороні кисті, спереду — між долонею та зімкнутими пальцями.
      // Розміри з виміру сітки моделі: долоня ≈ 9 см завширшки, ≈ 4 см завтовшки.
      c.clone().addScaledVector(n, Math.cos(th) * 0.038).addScaledVector(v, Math.sin(th) * 0.056).addScaledVector(d, adv)
    let th0 = 0, best = 9
    for (let i = 0; i < 64; i++) { const t = (i / 64) * Math.PI * 2, dist = ring(t, 0).distanceTo(target); if (dist < best) { best = dist; th0 = t } }
    const dir = side === 'l' ? 1 : -1
    const TURNS = 1.5, PER = 30, total = Math.round(TURNS * PER)
    const spiral: Vector3[] = []
    for (let i = 0; i <= total; i++) { const u = i / PER; spiral.push(ring(th0 + dir * u * Math.PI * 2, -0.026 * u)) }
    return spiral // [0] — вихід резинки, останній — вільний кінець (ховається в кулаці)
  }

  // ───────── фізика ланцюжка ─────────
  private make(poly: Vector3[], closed: boolean, slack: number, restLen?: number): Rope {
    const len = polyLen(closed ? [...poly, poly[0]] : poly)
    const n = Math.max(closed ? 24 : 10, Math.min(56, Math.round(len / 0.03)))
    const pts: Vector3[] = []
    const src = closed ? [...poly, poly[0]] : poly
    const cum = [0]; for (let i = 1; i < src.length; i++) cum.push(cum[i - 1] + src[i].distanceTo(src[i - 1]))
    let seg = 0
    const count = closed ? n : n
    for (let i = 0; i < count; i++) {
      const d = (closed ? i / n : i / (n - 1)) * len
      while (seg < src.length - 2 && d > cum[seg + 1]) seg++
      const u = (d - cum[seg]) / (cum[seg + 1] - cum[seg] || 1)
      pts.push(src[seg].clone().lerp(src[seg + 1], Math.min(1, u)))
    }
    const r: Rope = { p: pts, q: pts.map((x) => x.clone()), seg: (restLen ?? len * slack) / (closed ? n : n - 1), closed, a0: pts[0].clone(), b0: pts[n - 1].clone(), ct: pts.map(() => false), cn: pts.map(() => new Vector3(0, 1, 0)), p0: pts.map((x) => x.clone()), cs: pts.map(() => -1) }
    return r
  }

  private nudge(r: Rope, i: number, x: number, y: number, z: number) { const p = r.p[i]; p.x += x; p.y += y; p.z += z }

  private link(r: Rope, i: number, j: number) {
    const a = r.p[i], b = r.p[j]
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
    if (d <= r.seg || d < 1e-9) return                 // працює лише на розтяг
    const n = r.p.length
    const wa = !r.closed && i === 0 ? 0 : 1, wb = !r.closed && j === n - 1 ? 0 : 1
    const w = wa + wb; if (!w) return
    const f = Math.min(d - r.seg, MAX_PULL) / d
    if (wa) this.nudge(r, i, dx * f * (wa / w), dy * f * (wa / w), dz * f * (wa / w))
    if (wb) this.nudge(r, j, -dx * f * (wb / w), -dy * f * (wb / w), -dz * f * (wb / w))
  }

  private solve(r: Rope, forward: boolean) {
    const n = r.p.length, m = r.closed ? n : n - 1
    for (let k = 0; k < m; k++) { const i = forward ? k : m - 1 - k; this.link(r, i, (i + 1) % n) }
  }

  private collide(r: Rope) {
    const n = r.p.length
    for (let i = 0; i < n; i++) {
      if (!r.closed && (i === 0 || i === n - 1)) continue
      const p = r.p[i]
      let hit = false, sphere = -1
      if (p.y < BAND_R) { p.y = BAND_R; hit = true; r.cn[i].set(0, 1, 0) }                    // підлога
      if (this.col && this.col.resolve(p, CONTACT_R, r.cn[i])) { hit = true; sphere = this.col.lastHit }   // тіло
      r.ct[i] = hit; r.cs[i] = sphere
      if (hit) {
        // тертя: дотичне (відносно поверхні) зміщення за підкрок гаситься; поверхня, що рухається, несе частинку
        const n3 = r.cn[i], p0 = r.p0[i]
        let dx = p.x - p0.x, dy = p.y - p0.y, dz = p.z - p0.z
        const dn = dx * n3.x + dy * n3.y + dz * n3.z
        const tx = dx - n3.x * dn, ty = dy - n3.y * dn, tz = dz - n3.z * dn
        p.x -= tx * FRICTION; p.y -= ty * FRICTION; p.z -= tz * FRICTION
        r.q[i].copy(p)
      }
    }
  }

  private relax(r: Rope, iters: number) {
    for (let it = 0; it < iters; it++) { this.solve(r, it % 2 === 0); this.collide(r) }
    // виштовхування від однієї точки може заштовхнути в сусідню: кілька фінальних проходів без зв'язків
    this.collide(r); this.collide(r); this.collide(r)
  }

  private simulate(r: Rope, a: Vector3 | null, b: Vector3 | null, dt: number) {
    const n = r.p.length
    if (dt <= 0) {                                    // «усталити» (перемотування, перший кадр): лише зв'язки й колізії
      if (!r.closed && a && b) { r.p[0].copy(a); r.p[n - 1].copy(b) }
      this.relax(r, 40)
    } else {
      const h = Math.min(dt, 1 / 20) / SUB
      // поверхня, на якій лежить резинка, за цей кадр зсунулась: частинки в контакті їдуть разом із нею
      if (this.col) {
        const d = new Vector3()
        for (let i = 0; i < n; i++) if (r.ct[i] && r.cs[i] >= 0) { this.col.delta(r.cs[i], d); r.p[i].add(d); r.q[i].add(d) }
      }
      for (let s = 0; s < SUB; s++) {
        const t = (s + 1) / SUB
        if (!r.closed && a && b) { r.p[0].lerpVectors(r.a0, a, t); r.p[n - 1].lerpVectors(r.b0, b, t) }
        for (let i = 0; i < n; i++) r.p0[i].copy(r.p[i])
        for (let i = 0; i < n; i++) {
          if (!r.closed && (i === 0 || i === n - 1)) continue
          const p = r.p[i], q = r.q[i]
          const vx = (p.x - q.x) * DAMP, vy = (p.y - q.y) * DAMP, vz = (p.z - q.z) * DAMP
          q.copy(p)
          p.x += vx; p.y += vy - G * h * h; p.z += vz
        }
        this.relax(r, ITER)
      }
    }
    if (a) r.a0.copy(a)
    if (b) r.b0.copy(b)
  }

  /** Ділянка резинки між закріпленими точками a і b; при першому зверненні стартує з `guess` (приблизний шлях). */
  private rope(key: string, a: Vector3, b: Vector3, guess: () => Vector3[], dt: number, restLen?: number): Vector3[] {
    let r = this.ropes.get(key)
    if (!r) {
      r = this.make(guess(), false, 0.93, this.rest?.[key] ?? restLen)
      this.ropes.set(key, r)
      this.simulate(r, a, b, 0)
      this.relax(r, 60)
    }
    this.simulate(r, a, b, dt)
    return r.p
  }

  points(rig: Rig, dt = 0): Vector3[] {
    const w = (n: string) => rig.bones.get(n)!.obj.getWorldPosition(new Vector3())
    const spec = this.spec
    if (spec.anchor === 'knee-loop') return this.kneeLoop(w, dt)
    const handPos = { l: w('hand_l'), r: w('hand_r') }
    let raw: Vector3[] = []
    const finish = (el: Vector3[], keys: string[]) => {
      this.elastic = polyLen(el)
      this.restLength = this.elastic + keys.reduce((a, k) => { const r = this.ropes.get(k)!; return a + r.seg * (r.p.length - 1) - polyLen(r.p) }, 0)
      return new CatmullRomCurve3(raw, false, 'centripetal').getSpacedPoints(260)
    }
    const line = (a: Vector3, b: Vector3) => () => [a.clone(), b.clone()]

    if (spec.anchor === 'under-feet') {
      const feet = {} as Record<'l' | 'r', { out: Vector3; under: Vector3[] }>
      for (const side of ['l', 'r'] as const) {
        const foot = w(`foot_${side}`), ball = w(`ball_${side}`), mid = foot.clone().lerp(ball, 0.45)
        const s = foot.x >= 0 ? 1 : -1                       // знак сторони по X (ліва = +X у цій моделі)
        feet[side] = {
          out: new Vector3(foot.x + s * 0.062, 0.05, mid.z),  // де резинка залишає стопу збоку
          under: [                                             // під підйомом стопи: збоку → під підошвою → усередину
            new Vector3(foot.x + s * 0.058, 0.014, mid.z), new Vector3(foot.x, BAND_R, mid.z), new Vector3(foot.x - s * 0.05, BAND_R, mid.z),
          ],
        }
      }
      const spL = this.wrist(rig, 'l', feet.l.out), spR = this.wrist(rig, 'r', feet.r.out)
      const cl = this.rope('l', spL[0], feet.l.out, line(spL[0], feet.l.out), dt), cr = this.rope('r', spR[0], feet.r.out, line(spR[0], feet.r.out), dt)
      const mid = [...feet.l.under, ...feet.r.under.slice().reverse()]
      raw = [...spL.slice(1).reverse(), ...cl, ...mid, ...cr.slice().reverse(), ...spR.slice(1)]
      return finish([...cl, ...mid, ...cr.slice().reverse()], ['l', 'r'])
    }

    if (spec.anchor === 'between-hands') {
      const spL = this.wrist(rig, 'l', handPos.r), spR = this.wrist(rig, 'r', handPos.l)
      const c = this.rope('h', spL[0], spR[0], line(spL[0], spR[0]), dt, spec.rest)
      raw = [...spL.slice(1).reverse(), ...c, ...spR.slice(1)]
      return finish(c, ['h'])
    }

    if (spec.anchor === 'fixed-point') {
      const P = new Vector3(...spec.point)
      const spL = this.wrist(rig, 'l', P), spR = this.wrist(rig, 'r', P)
      const cl = this.rope('l', spL[0], P, line(spL[0], P), dt), cr = this.rope('r', spR[0], P, line(spR[0], P), dt)
      raw = [...spL.slice(1).reverse(), ...cl, ...cr.slice(0, -1).reverse(), ...spR.slice(1)]
      return finish([...cl, ...cr.slice(0, -1).reverse()], ['l', 'r'])
    }

    if (spec.anchor === 'around-back') {
      // Одна ділянка від кулака до кулака; шлях за спиною — лише початкове наближення, далі її тримають натяг і колізії з тілом
      const WL = rig.point('spine_03', [0.12, 0.09, -0.2]), WR = rig.point('spine_03', [-0.12, 0.09, -0.2]), WM = rig.point('spine_03', [0, 0.09, -0.22])
      const spL = this.wrist(rig, 'l', WL), spR = this.wrist(rig, 'r', WR)
      const c = this.rope('h', spL[0], spR[0], () => [spL[0].clone(), WL, WM, WR, spR[0].clone()], dt)
      raw = [...spL.slice(1).reverse(), ...c, ...spR.slice(1)]
      return finish(c, ['h'])
    }

    // around-feet: сидячи, резинка охоплює підошви; кінці в руках
    const FL = rig.point('foot_l', [0, -0.1, 0.07]), FR = rig.point('foot_r', [0, -0.1, 0.07])
    const spL = this.wrist(rig, 'l', FL), spR = this.wrist(rig, 'r', FR)
    const cl = this.rope('l', spL[0], FL, line(spL[0], FL), dt), cr = this.rope('r', spR[0], FR, line(spR[0], FR), dt)
    raw = [...spL.slice(1).reverse(), ...cl, ...cr.slice().reverse(), ...spR.slice(1)]
    return finish([...cl, ...cr.slice().reverse()], ['l', 'r'])
  }

  /** Замкнена петля навколо обох стегон над колінами: початкова форма «стадіон», далі її стискає натяг і тримають стегна. */
  private kneeLoop(w: (n: string) => Vector3, dt: number): Vector3[] {
    let r = this.ropes.get('loop')
    if (!r) {
      const f = 0.78
      const pl = w('thigh_l').lerp(w('calf_l'), f), pr = w('thigh_r').lerp(w('calf_r'), f)
      const d = w('calf_l').sub(w('thigh_l')).add(w('calf_r')).sub(w('thigh_r')).normalize()
      const u = pl.clone().sub(pr); u.addScaledVector(d, -u.dot(d)).normalize()
      const v = new Vector3().crossVectors(d, u).normalize()
      const rr = 0.108 + (0.078 - 0.108) * f + BAND_R + 0.01
      const pts: Vector3[] = []
      const N = 14
      for (let i = 0; i <= N; i++) { const a = -Math.PI / 2 + (i / N) * Math.PI; pts.push(pl.clone().addScaledVector(u, Math.cos(a) * rr).addScaledVector(v, Math.sin(a) * rr)) }
      for (let i = 0; i <= N; i++) { const a = Math.PI / 2 + (i / N) * Math.PI; pts.push(pr.clone().addScaledVector(u, Math.cos(a) * rr).addScaledVector(v, Math.sin(a) * rr)) }
      r = this.make(pts, true, 0.9, this.rest?.loop)
      this.ropes.set('loop', r)
      this.simulate(r, null, null, 0); this.relax(r, 60)
    }
    this.simulate(r, null, null, dt)
    this.elastic = polyLen([...r.p, r.p[0]])
    this.restLength = r.seg * r.p.length
    return new CatmullRomCurve3(r.p, true, 'centripetal').getSpacedPoints(260)
  }
}

const SEG = 200, RAD = 8

/** Трубка, що перебудовується на місці кожного кадру (без нових алокацій геометрії). */
export class BandMesh {
  geometry = new BufferGeometry()
  restLength = 0
  private pos = new Float32Array((SEG + 1) * RAD * 3)
  private nor = new Float32Array((SEG + 1) * RAD * 3)
  private col = new Float32Array((SEG + 1) * RAD * 3)

  constructor() {
    const idx: number[] = []
    for (let i = 0; i < SEG; i++) for (let j = 0; j < RAD; j++) {
      const a = i * RAD + j, b = i * RAD + ((j + 1) % RAD), c = (i + 1) * RAD + j, d = (i + 1) * RAD + ((j + 1) % RAD)
      idx.push(a, c, b, b, c, d)
    }
    this.geometry.setIndex(idx)
    this.geometry.setAttribute('position', new BufferAttribute(this.pos, 3).setUsage(35048))
    this.geometry.setAttribute('normal', new BufferAttribute(this.nor, 3).setUsage(35048))
    this.geometry.setAttribute('color', new BufferAttribute(this.col, 3).setUsage(35048))
  }

  /** Повертає розтяг (довжина / довжина у спокої). */
  update(points: Vector3[], relaxed: Color, stretched: Color, elasticLen?: number, baseRadius = 0.012, closed = false): number {
    // довжина полілінії
    let len = 0
    const cum = [0]
    for (let i = 1; i < points.length; i++) { len += points[i].distanceTo(points[i - 1]); cum.push(len) }
    const el = elasticLen ?? len
    if (!this.restLength) this.restLength = el * 0.93
    const stretch = Math.max(1, el / this.restLength)
    const radius = baseRadius / Math.sqrt(stretch) // збереження об'єму: тонша при розтягу
    const col = new Color().copy(relaxed).lerp(stretched, Math.min(1, (stretch - 1) / 0.5))

    const p = new Vector3(), tan = new Vector3(), n = new Vector3(), bn = new Vector3(), up = new Vector3(0, 1, 0)
    let seg = 0
    for (let i = 0; i <= SEG; i++) {
      const d = (i / SEG) * len
      while (seg < points.length - 2 && d > cum[seg + 1]) seg++
      const u = (d - cum[seg]) / (cum[seg + 1] - cum[seg] || 1)
      p.copy(points[seg]).lerp(points[seg + 1], Math.min(1, u))
      tan.copy(points[seg + 1]).sub(points[seg]).normalize()
      n.crossVectors(tan, Math.abs(tan.y) > 0.95 ? new Vector3(1, 0, 0) : up).normalize()
      bn.crossVectors(tan, n).normalize()
      // закруглені кінці: радіус плавно сходить нанівець на останніх ~радіусах довжини
      const edge = closed ? 1 : Math.min(d, len - d) / radius
      const rr = radius * (edge >= 1 ? 1 : Math.sqrt(Math.max(0, 1 - (1 - edge) * (1 - edge))))
      for (let j = 0; j < RAD; j++) {
        const a = (j / RAD) * Math.PI * 2, cx = Math.cos(a), sy = Math.sin(a)
        const nx = n.x * cx + bn.x * sy, ny = n.y * cx + bn.y * sy, nz = n.z * cx + bn.z * sy
        const k = (i * RAD + j) * 3
        this.pos[k] = p.x + nx * rr; this.pos[k + 1] = p.y + ny * rr; this.pos[k + 2] = p.z + nz * rr
        this.nor[k] = nx; this.nor[k + 1] = ny; this.nor[k + 2] = nz
        this.col[k] = col.r; this.col[k + 1] = col.g; this.col[k + 2] = col.b
      }
    }
    for (const a of ['position', 'normal', 'color'] as const) (this.geometry.attributes[a] as BufferAttribute).needsUpdate = true
    this.geometry.computeBoundingSphere()
    return stretch
  }

  dispose() { this.geometry.dispose() }
}
