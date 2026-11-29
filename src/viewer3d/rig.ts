import { Euler, Object3D, Quaternion, Vector3 } from 'three'

/** Поворот кістки у градусах [x, y, z] навколо осей ПЕРСОНАЖА (X — вбік, Y — вгору, Z — вперед). */
export type Rot = [number, number, number]
export type IkEnd = 'hand_l' | 'hand_r' | 'foot_l' | 'foot_r'
export interface IkTarget {
  /** Куди поставити зап'ястя/щиколотку. Без attach — світові координати (метри). */
  t: [number, number, number]
  /** Якщо задано, t — зсув від цієї кістки: у стоячих осях персонажа, що повертаються разом із кісткою (follow 'bone'),
   *  або у світових осях (follow 'world': «рука висить під плечем»). */
  attach?: string
  follow?: 'bone' | 'world'
  /** Куди дивиться лікоть/коліно (напрямок у світових осях). Типово: лікті назад, коліна вперед. */
  pole?: [number, number, number]
  /** Абсолютна орієнтація кінцевої кістки (приріст до T-пози, градуси). Для стоп типово 0 — підошва рівно. */
  orient?: Rot
}
export interface Pose {
  /** Тіло «дошкою» (віджимання, планка): кут нахилу φ від вертикалі. Таз і стопи рахуються з відкаліброваної таблиці, носки лежать на підлозі. */
  plank?: number
  /** Кінцівки, які стоять «на місці» (долоні на підлозі, стопи в землі): згини ліктів/колін рахуються автоматично. */
  ik?: Partial<Record<IkEnd, IkTarget>>
  bones?: Record<string, Rot>
  /** Обертання в ЛОКАЛЬНИХ осях кістки (для пальців: стиснути кулак). Додається після bones. */
  local?: Record<string, Rot>
  /** Зсув таза в метрах у світових осях (для присідань тощо) */
  hips?: [number, number, number]
}

const DEG = Math.PI / 180
const qTmp = new Quaternion()
const eTmp = new Euler()

interface BoneInfo {
  obj: Object3D
  parent: Object3D | null
  parentBone: string | null
  restLocal: Quaternion
  restPos: Vector3
  restWorld: Quaternion
}

/**
 * FK-ригер: кожна кістка отримує ПРИРІСТ обертання навколо осей персонажа
 * (Euler XYZ: спочатку Z, потім Y, потім X), що застосовується ПІСЛЯ руху батьківських кісток.
 * Завдяки цьому автору анімації не треба знати локальні осі кісток конкретної моделі.
 */
const IK_CHAIN: Record<IkEnd, [string, string]> = {
  hand_l: ['upperarm_l', 'lowerarm_l'], hand_r: ['upperarm_r', 'lowerarm_r'],
  foot_l: ['thigh_l', 'calf_l'], foot_r: ['thigh_r', 'calf_r'],
}
const v1 = new Vector3(), v2 = new Vector3(), v3 = new Vector3(), v4 = new Vector3()

export class Rig {
  bones = new Map<string, BoneInfo>()
  order: string[] = []
  private worldParent = new Map<Object3D, Quaternion>()
  private root: Object3D
  private limb = {} as Record<IkEnd, [number, number]>

  constructor(root: Object3D) {
    this.root = root
    root.updateWorldMatrix(true, true)
    const getW = (o: Object3D) => o.getWorldQuaternion(new Quaternion())
    root.traverse((o) => {
      if (!(o as any).isBone) return
      const p = o.parent
      const parentBone = p && (p as any).isBone ? p.name : null
      this.bones.set(o.name, {
        obj: o, parent: p, parentBone,
        restLocal: o.quaternion.clone(), restPos: o.position.clone(), restWorld: getW(o),
      })
      if (p) this.worldParent.set(p, getW(p))
      this.order.push(o.name)
    })
    // довжини ланок кінцівок (для IK)
    for (const end of Object.keys(IK_CHAIN) as IkEnd[]) {
      const [a, b] = IK_CHAIN[end]
      const pa = this.bones.get(a)!.obj.getWorldPosition(new Vector3()), pb = this.bones.get(b)!.obj.getWorldPosition(new Vector3())
      const pe = this.bones.get(end)!.obj.getWorldPosition(new Vector3())
      this.limb[end] = [pa.distanceTo(pb), pb.distanceTo(pe)]
    }
  }

  has = (name: string) => this.bones.has(name)

  /** Світова точка, прив'язана до кістки: offset задано в стоячих осях персонажа й повертається разом із кісткою. */
  point(boneName: string, offset: [number, number, number] | Vector3): Vector3 {
    const b = this.bones.get(boneName)!
    const o = Array.isArray(offset) ? new Vector3(...offset) : offset.clone()
    const cur = b.obj.getWorldQuaternion(new Quaternion())
    return o.applyQuaternion(b.restWorld.clone().invert()).applyQuaternion(cur).add(b.obj.getWorldPosition(new Vector3()))
  }

  /** Повертає кістку так, щоб напрямок на дочірню точку збігся з бажаним (мінімальний поворот, скрут зберігається). */
  private aim(boneName: string, childWorld: Vector3, desiredWorld: Vector3) {
    const b = this.bones.get(boneName)!.obj
    b.getWorldPosition(v1)
    v2.copy(childWorld).sub(v1).normalize()
    v3.copy(desiredWorld).sub(v1).normalize()
    const dq = new Quaternion().setFromUnitVectors(v2, v3)
    const wq = b.getWorldQuaternion(new Quaternion()).premultiply(dq)
    const pq = b.parent!.getWorldQuaternion(new Quaternion())
    b.quaternion.copy(pq.invert().multiply(wq))
    b.updateMatrixWorld(true)
  }

  private solveIk(end: IkEnd, spec: IkTarget) {
    const [rootN, midN] = IK_CHAIN[end]
    const R = this.bones.get(rootN)!.obj, M = this.bones.get(midN)!.obj, E = this.bones.get(end)!.obj
    const [l1, l2] = this.limb[end]
    const left = end.endsWith('_l'), s = left ? 1 : -1
    const arm = end.startsWith('hand')

    // ціль у світових координатах
    let T: Vector3
    if (spec.attach) {
      T = spec.follow === 'world'
        ? this.bones.get(spec.attach)!.obj.getWorldPosition(new Vector3()).add(new Vector3(...spec.t))
        : this.point(spec.attach, spec.t)
    } else T = new Vector3(...spec.t)

    const pR = R.getWorldPosition(new Vector3())
    const u = T.clone().sub(pR)
    const d = Math.min((l1 + l2) * 0.999, Math.max(0.02, u.length()))
    u.normalize()
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
    const h = Math.sqrt(Math.max(0, l1 * l1 - a * a))
    const pole = new Vector3(...(spec.pole ?? (arm ? [0.35 * s, -0.15, -1] : [0.12 * s, 0, 1]))).normalize()
    const perp = pole.addScaledVector(u, -pole.dot(u))
    if (perp.lengthSq() < 1e-6) perp.set(0, 0, 1).addScaledVector(u, -u.z)
    perp.normalize()
    const elbow = pR.clone().addScaledVector(u, a).addScaledVector(perp, h)
    const wrist = pR.clone().addScaledVector(u, d)

    this.aim(rootN, M.getWorldPosition(v4), elbow)
    this.aim(midN, E.getWorldPosition(v4), wrist)

    // орієнтація кінцівки: стопи типово рівно (підошва на підлозі), кисті — як є, якщо не задано
    const orient = spec.orient ?? (arm ? null : ([0, 0, 0] as Rot))
    if (orient) {
      const rb = this.bones.get(end)!
      const want = new Quaternion().setFromEuler(new Euler(orient[0] * DEG, orient[1] * DEG, orient[2] * DEG, 'XYZ')).multiply(rb.restWorld)
      const pq = E.parent!.getWorldQuaternion(new Quaternion())
      E.quaternion.copy(pq.invert().multiply(want))
      E.updateMatrixWorld(true)
    }
  }

  apply(pose: Pose) {
    const D = new Map<string, Quaternion>() // накопичене світове обертання кістки відносно спокою
    const I = new Quaternion()
    for (const name of this.order) {
      const b = this.bones.get(name)!
      const rot = pose.bones?.[name]
      const loc = pose.local?.[name]
      const Dp = (b.parentBone && D.get(b.parentBone)) || I
      if (!rot && !loc && Dp === I) { b.obj.quaternion.copy(b.restLocal); D.set(name, I); continue }
      const q = rot ? qTmp.setFromEuler(eTmp.set(rot[0] * DEG, rot[1] * DEG, rot[2] * DEG, 'XYZ')).clone() : new Quaternion()
      const Db = q.multiply(Dp)             // Q * Dp
      D.set(name, Db)
      const rwp = (b.parentBone ? this.bones.get(b.parentBone)!.restWorld : this.worldParent.get(b.parent!)) ?? I
      // local = rwp⁻¹ · Dp⁻¹ · Q · Dp · rwp · restLocal
      const conj = Dp.clone().invert().multiply(Db)            // Dp⁻¹ · Q · Dp
      const local = rwp.clone().invert().multiply(conj).multiply(rwp).multiply(b.restLocal)
      if (loc) local.multiply(qTmp.setFromEuler(eTmp.set(loc[0] * DEG, loc[1] * DEG, loc[2] * DEG, 'XYZ')))
      b.obj.quaternion.copy(local)
    }
    const hips = this.bones.get('pelvis')
    if (hips) {
      hips.obj.position.copy(hips.restPos)
      if (pose.hips) {
        // зсув задано у світових осях → переводимо в локальні осі батька тазу (root може бути повернутий)
        const rwp = (hips.parentBone ? this.bones.get(hips.parentBone)!.restWorld : this.worldParent.get(hips.parent!)) ?? new Quaternion()
        hips.obj.position.add(new Vector3(...pose.hips).applyQuaternion(rwp.clone().invert()))
      }
    }
    if (pose.ik) {
      this.root.updateMatrixWorld(true)
      for (const end of Object.keys(pose.ik) as IkEnd[]) { const spec = pose.ik[end]; if (spec) this.solveIk(end, spec) }
    }
  }
}
