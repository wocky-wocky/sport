import { BufferAttribute, Matrix4, SkinnedMesh, Vector3 } from 'three'

/** Радіус сфери за частиною тіла (м): приблизно половина товщини; центр лежить на цій глибині від поверхні. */
function radiusFor(bone: string): number {
  if (/^(pelvis|spine)/.test(bone)) return 0.075
  if (/^thigh/.test(bone)) return 0.07
  if (/^calf/.test(bone)) return 0.05
  if (/^(Head)/.test(bone)) return 0.07
  if (/^neck/.test(bone)) return 0.045
  if (/^clavicle/.test(bone)) return 0.04
  if (/^upperarm/.test(bone)) return 0.045
  if (/^lowerarm/.test(bone)) return 0.035
  if (/^(foot|ball)/.test(bone)) return 0.03
  return 0.04
}

const SKIP_BONES = /^(hand|thumb|index|middle|ring|pinky)/   // кисті не колайдять: резинка обмотана навколо кулака
const CELL = 0.1   // ≥ найбільшого радіуса (сфера + резинка), тож сусідні 27 комірок покривають усе потрібне

/**
 * Колайдер тіла: ОБ'ЄМНА хмара сфер, що заповнює тіло аватара.
 * Радіус сфери залежить від частини тіла (торс ≈ 7.5 см, стегно 7, плече 4.5, передпліччя 3.5…), центр лежить на глибині радіуса
 * від поверхні (вздовж нормалі), тож об'єднання сфер покриває весь об'єм від поверхні до центру. Тому частинка резинки, яка
 * опинилась усередині тіла, ЗАВЖДИ в якійсь сфері й виштовхується назовні (від центру сфери). Колайдер лише з точок на поверхні
 * цього не вміє: частинка під поверхнею не відрізняється від частинки над нею й може сповзти вглиб.
 * Кожна сфера наслідує skin-ваги вершини, з якої створена, тому рухається разом з кістками. Просторовий хеш робить запит дешевим.
 */
export class BodyCollider {
  n = 0
  /** радіус кожної сфери (залежить від частини тіла) */
  private rad: Float32Array
  private cb: Float32Array            // центри в bind-просторі
  private si: Uint16Array             // 4 кістки на сферу
  private sw: Float32Array            // 4 ваги
  private world: Float32Array         // світові центри цього кадру
  private prev: Float32Array          // ... і попереднього (щоб знати, як рухається поверхня: тертя «несе» резинку разом зі шкірою)
  /** індекс сфери останнього контакту (після resolve) */
  lastHit = -1
  private mats: Matrix4[]
  private C = new Matrix4()
  private grid = new Map<number, number[]>()

  constructor(private body: SkinnedMesh, restPos: BufferAttribute, spacing = 0.035) {
    const geo = body.geometry
    const V = restPos.count
    // нормалі з граней у світовій позі спокою (за площею)
    const nrm = new Float32Array(V * 3)
    const idx = geo.index!
    const a = new Vector3(), b = new Vector3(), c = new Vector3(), e1 = new Vector3(), e2 = new Vector3()
    for (let t = 0; t < idx.count; t += 3) {
      const i0 = idx.getX(t), i1 = idx.getX(t + 1), i2 = idx.getX(t + 2)
      a.fromBufferAttribute(restPos, i0); b.fromBufferAttribute(restPos, i1); c.fromBufferAttribute(restPos, i2)
      e1.subVectors(b, a); e2.subVectors(c, a); e1.cross(e2)
      for (const i of [i0, i1, i2]) { nrm[i * 3] += e1.x; nrm[i * 3 + 1] += e1.y; nrm[i * 3 + 2] += e1.z }
    }
    for (let i = 0; i < V; i++) {
      const l = Math.hypot(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]) || 1
      nrm[i * 3] /= l; nrm[i * 3 + 1] /= l; nrm[i * 3 + 2] /= l
    }

    const skinIndex = geo.attributes.skinIndex, skinWeight = geo.attributes.skinWeight
    const bones = body.skeleton.bones
    // кандидати: усе, крім кистей і пальців
    const cand: number[] = []
    for (let i = 0; i < V; i++) {
      let best = 0, bw = -1
      for (let k = 0; k < 4; k++) { const w = skinWeight.getComponent(i, k); if (w > bw) { bw = w; best = skinIndex.getComponent(i, k) } }
      if (!SKIP_BONES.test(bones[best].name)) cand.push(i)
    }
    // найвіддаленіша вибірка → рівномірні сфери
    const chosen: number[] = []
    const minD = new Float32Array(cand.length).fill(Infinity)
    let next = 0
    const sp2 = spacing * spacing
    for (;;) {
      const v = cand[next]; chosen.push(v)
      const px = restPos.getX(v), py = restPos.getY(v), pz = restPos.getZ(v)
      let far = -1, farD = 0
      for (let k = 0; k < cand.length; k++) {
        const j = cand[k]
        const dx = restPos.getX(j) - px, dy = restPos.getY(j) - py, dz = restPos.getZ(j) - pz
        const d = dx * dx + dy * dy + dz * dz
        if (d < minD[k]) minD[k] = d
        if (minD[k] > farD) { farD = minD[k]; far = k }
      }
      if (far < 0 || farD < sp2) break
      next = far
    }

    this.n = chosen.length
    this.rad = new Float32Array(this.n)
    this.cb = new Float32Array(this.n * 3)
    this.si = new Uint16Array(this.n * 4)
    this.sw = new Float32Array(this.n * 4)
    this.world = new Float32Array(this.n * 3)
    this.prev = new Float32Array(this.n * 3)
    this.mats = bones.map(() => new Matrix4())
    body.updateMatrixWorld(true)
    // Світ → «базовий» простір вершин. У стисненій моделі сирі координати не в метрах: масштаб розкодування запечений
    // у зворотні bind-матриці кісток, тому крім bind-матриці треба обернути ще й зважену матрицю кісток вершини.
    for (let i = 0; i < bones.length; i++) this.mats[i].multiplyMatrices(bones[i].matrixWorld, body.skeleton.boneInverses[i])
    const toBind = body.bindMatrix.clone().multiply(body.matrixWorld.clone().invert())   // C⁻¹
    const Mv = new Matrix4()
    const p = new Vector3()
    chosen.forEach((v, s) => {
      Mv.elements.fill(0)
      let bestW = -1, bestBone = 0
      for (let k = 0; k < 4; k++) {
        const w = skinWeight.getComponent(v, k); this.si[s * 4 + k] = skinIndex.getComponent(v, k); this.sw[s * 4 + k] = w
        if (w > bestW) { bestW = w; bestBone = this.si[s * 4 + k] }
        if (!w) continue
        const e = this.mats[this.si[s * 4 + k]].elements
        for (let q = 0; q < 16; q++) Mv.elements[q] += w * e[q]
      }
      const inward = (this.rad[s] = radiusFor(bones[bestBone].name))
      p.set(restPos.getX(v) - nrm[v * 3] * inward, restPos.getY(v) - nrm[v * 3 + 1] * inward, restPos.getZ(v) - nrm[v * 3 + 2] * inward)
      p.applyMatrix4(toBind).applyMatrix4(Mv.invert())
      this.cb[s * 3] = p.x; this.cb[s * 3 + 1] = p.y; this.cb[s * 3 + 2] = p.z
    })
    this.update(); this.prev.set(this.world)
  }

  /** Зсув центру сфери за останній кадр. */
  delta(s: number, out: Vector3) {
    return out.set(this.world[s * 3] - this.prev[s * 3], this.world[s * 3 + 1] - this.prev[s * 3 + 1], this.world[s * 3 + 2] - this.prev[s * 3 + 2])
  }

  /** Перерахувати положення сфер за поточною позою (викликати після оновлення світових матриць кісток). */
  update() {
    const { body, mats, n, cb, si, sw, world } = this
    this.prev.set(world)
    const bones = body.skeleton.bones, inv = body.skeleton.boneInverses
    for (let i = 0; i < bones.length; i++) mats[i].multiplyMatrices(bones[i].matrixWorld, inv[i])
    this.C.multiplyMatrices(body.matrixWorld, body.bindMatrixInverse)
    const C = this.C.elements
    for (let s = 0; s < n; s++) {
      const x = cb[s * 3], y = cb[s * 3 + 1], z = cb[s * 3 + 2]
      let ax = 0, ay = 0, az = 0
      for (let k = 0; k < 4; k++) {
        const w = sw[s * 4 + k]; if (!w) continue
        const m = mats[si[s * 4 + k]].elements
        ax += w * (m[0] * x + m[4] * y + m[8] * z + m[12])
        ay += w * (m[1] * x + m[5] * y + m[9] * z + m[13])
        az += w * (m[2] * x + m[6] * y + m[10] * z + m[14])
      }
      world[s * 3] = C[0] * ax + C[4] * ay + C[8] * az + C[12]
      world[s * 3 + 1] = C[1] * ax + C[5] * ay + C[9] * az + C[13]
      world[s * 3 + 2] = C[2] * ax + C[6] * ay + C[10] * az + C[14]
    }
    // просторовий хеш
    this.grid.clear()
    for (let s = 0; s < n; s++) {
      const key = hash(Math.floor(world[s * 3] / CELL), Math.floor(world[s * 3 + 1] / CELL), Math.floor(world[s * 3 + 2] / CELL))
      const arr = this.grid.get(key)
      if (arr) arr.push(s); else this.grid.set(key, [s])
    }
  }

  /** Виштовхує точку (центр резинки радіусом `r`) із сфер. Повертає true, якщо був контакт; normalOut — нормаль останнього контакту. */
  resolve(p: Vector3, r: number, normalOut?: Vector3): boolean {
    const rad = this.rad
    const ix = Math.floor(p.x / CELL), iy = Math.floor(p.y / CELL), iz = Math.floor(p.z / CELL)
    const w = this.world
    let hit = false
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const arr = this.grid.get(hash(ix + dx, iy + dy, iz + dz))
      if (!arr) continue
      for (let k = 0; k < arr.length; k++) {
        const s = arr[k]
        const R = rad[s] + r
        const ox = p.x - w[s * 3], oy = p.y - w[s * 3 + 1], oz = p.z - w[s * 3 + 2]
        const d2 = ox * ox + oy * oy + oz * oz
        if (d2 >= R * R) continue
        const d = Math.sqrt(d2) || 1e-6
        const f = R / d
        p.set(w[s * 3] + ox * f, w[s * 3 + 1] + oy * f, w[s * 3 + 2] + oz * f)
        if (normalOut) normalOut.set(ox / d, oy / d, oz / d)    // нормаль контакту (від тіла) — для тертя
        this.lastHit = s
        hit = true
      }
    }
    return hit
  }

  /** Лише для розробки: для кожної сфери відстань до найближчої справжньої вершини (має ≈ дорівнювати sphereR). */
  selfCheck(verts: Vector3[]) {
    const w = this.world, out: number[] = []
    const p = new Vector3()
    for (let s = 0; s < this.n; s++) {
      p.set(w[s * 3], w[s * 3 + 1], w[s * 3 + 2])
      let d = 9; for (const q of verts) d = Math.min(d, p.distanceTo(q))
      out.push(d)
    }
    out.sort((a, b) => a - b)
    return { n: this.n, min: +(out[0] * 1000).toFixed(1), median: +(out[out.length >> 1] * 1000).toFixed(1), p95: +(out[Math.floor(out.length * 0.95)] * 1000).toFixed(1), max: +(out[out.length - 1] * 1000).toFixed(1) }
  }

  /** Найближча відстань від точки до поверхні сфер (для перевірок), < 0 — всередині. */
  distance(p: Vector3): number {
    let best = Infinity
    const w = this.world
    for (let s = 0; s < this.n; s++) {
      const d = Math.hypot(p.x - w[s * 3], p.y - w[s * 3 + 1], p.z - w[s * 3 + 2]) - this.rad[s]
      if (d < best) best = d
    }
    return best
  }
}

function hash(x: number, y: number, z: number) { return (x * 73856093) ^ (y * 19349663) ^ (z * 83492791) }
