import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { Rig } from './rig'
import { muscleMask, type MuscleId } from './muscles'
import { BandMesh, BandPath } from './bands'
import { BodyCollider } from './bodycollider'
import { samplePose, type CameraPreset, type Exercise3D, type Frame } from './exercises3d'

export const MODEL_URL = `${import.meta.env.BASE_URL}models/avatar.glb`

const BODY = new THREE.Color('#cfd0d6')
const MUSCLE = new THREE.Color('#E5383B')   // усі задіяні м'язи — один колір
const BAND = new THREE.Color('#B59DE9')     // резинка завжди одного кольору
const DEFAULT_FRAME: Frame = { target: [0, 0.93, 0], halfW: 0.62, halfH: 1.02 }
const DIRS: Record<CameraPreset, THREE.Vector3> = {
  front: new THREE.Vector3(0, 0.04, 1),
  side: new THREE.Vector3(1, 0.04, 0),
  threeQuarter: new THREE.Vector3(0.7, 0.16, 1),
  back: new THREE.Vector3(0, 0.04, -1),
}

/**
 * Єдиний 3D-рушій на весь додаток: рендерер, сцена, аватар і резинка створюються ОДИН раз (у простої),
 * а при відкритті вправи <canvas> лише вставляється у блок. Тому вправа відкривається без ініціалізації WebGL,
 * без розбору моделі й без компіляції шейдерів.
 */
export class Engine {
  readonly renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(30, 0.8, 0.1, 30)
  private controls: OrbitControls
  private avatar: THREE.Object3D
  private rig: Rig
  private body: THREE.SkinnedMesh
  private restPos: THREE.BufferAttribute
  private collider: BodyCollider
  /** остання побудована лінія резинки (для перевірок у dev) */
  private lastBand: THREE.Vector3[] = []
  private band = new BandMesh()
  private path: BandPath | null = null
  private bandMesh: THREE.Mesh
  private target = new THREE.Vector3(0, 0.93, 0)
  private frame: Frame = DEFAULT_FRAME

  private ex: Exercise3D | null = null
  private phase = 0
  private frozen = false
  private highlight = true
  private preset: CameraPreset = 'threeQuarter'
  private active = false
  private host: HTMLElement | null = null
  private ro: ResizeObserver | null = null
  private raf = 0
  private last = 0
  private fit = 4
  private goal = new THREE.Vector3()
  private flying = false

  static async create(): Promise<Engine> {
    const loader = new GLTFLoader()
    loader.setMeshoptDecoder(MeshoptDecoder)
    const gltf = await loader.loadAsync(MODEL_URL)
    return new Engine(gltf.scene)
  }

  private constructor(source: THREE.Object3D) {
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' }))
    r.setClearColor(0x000000, 0)
    r.toneMapping = THREE.ACESFilmicToneMapping
    r.domElement.style.cssText = 'display:block;width:100%;height:100%'

    // Аватар: геометрія тіла клонується, бо в неї пишемо власні кольори
    const avatar = (this.avatar = cloneSkinned(source))
    let body!: THREE.SkinnedMesh
    avatar.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) body = o as THREE.SkinnedMesh })
    body.geometry = body.geometry.clone()
    body.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(body.geometry.attributes.position.count * 3), 3))
    body.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 })
    body.frustumCulled = false
    this.body = body
    // Позиції вершин у T-позі — для розмітки м'язів. Беремо через skinning: у стисненій моделі
    // (квантування) сирий атрибут position — не метри.
    avatar.updateMatrixWorld(true); body.skeleton.update()
    const n = body.geometry.attributes.position.count, rest = new Float32Array(n * 3), v = new THREE.Vector3()
    for (let i = 0; i < n; i++) { body.getVertexPosition(i, v).applyMatrix4(body.matrixWorld); rest.set([v.x, v.y, v.z], i * 3) }
    this.restPos = new THREE.BufferAttribute(rest, 3)
    this.rig = new Rig(avatar)
    this.collider = new BodyCollider(body, this.restPos)

    const bandMesh = (this.bandMesh = new THREE.Mesh(this.band.geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.05 })))
    bandMesh.frustumCulled = false

    // Світло
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.7))
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x6a6575, 0.55))
    const key = new THREE.DirectionalLight(0xffffff, 2.1); key.position.set(3, 5, 4); this.scene.add(key)
    const rim = new THREE.DirectionalLight(0xb59de9, 1.1); rim.position.set(-4, 2.5, -3); this.scene.add(rim)
    this.scene.add(avatar, bandMesh, this.makeFloor())

    this.controls = new OrbitControls(this.camera, r.domElement)
    const c = this.controls
    c.enablePan = false; c.enableDamping = false; c.target.copy(this.target)
    c.minPolarAngle = 0.25; c.maxPolarAngle = Math.PI / 2 + 0.2
    c.addEventListener('change', () => this.requestRender())

    // Прогрів GPU: компіляція шейдерів і завантаження буферів до того, як користувач відкриє вправу
    this.camera.position.set(2, 1.2, 3.4); this.camera.lookAt(this.target)
    r.setSize(8, 8, false)
    this.setExercise(null)
    r.compile(this.scene, this.camera)
    r.render(this.scene, this.camera)

    if (import.meta.env.DEV) {
      const w = window as any
      w.__v3 = { camera: this.camera, controls: this.controls, invalidate: () => this.requestRender(), engine: this }
      // програти фізику в реальному часі (1 цикл прогріву + до потрібної фази) і зупинитись — для знімків
      w.__v3sim = (target: number, fps = 60) => {
        const ex = this.ex; if (!ex) return
        this.frozen = true; this.path?.reset()
        const frames = Math.round(ex.duration * fps), total = frames + Math.round(target * frames)
        this.phase = 0; this.drawFrame(0)
        for (let f = 0; f <= total; f++) { this.phase = (f % frames) / frames; this.drawFrame(1 / fps) }
        this.requestRender()
      }
      w.__v3pose = (p: number) => { this.frozen = true; this.phase = p; this.path?.reset(); this.drawFrame(0); this.requestRender() }
    }
  }

  private makeFloor() {
    const c = document.createElement('canvas'); c.width = c.height = 256
    const g = c.getContext('2d')!
    const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128)
    grad.addColorStop(0, 'rgba(200,250,61,0.28)'); grad.addColorStop(0.45, 'rgba(181,157,233,0.14)'); grad.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = grad; g.fillRect(0, 0, 256, 256)
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace
    const m = new THREE.Mesh(new THREE.CircleGeometry(1.25, 48), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }))
    m.rotation.x = -Math.PI / 2; m.position.y = 0.001
    return m
  }

  // ---- керування зі сторони UI ----
  setExercise(ex: Exercise3D | null) {
    this.ex = ex; this.phase = 0; this.frozen = false
    if (!ex) { this.rig.apply({}); return }
    this.path = ex.band ? new BandPath(ex.band, this.collider, this.calibrate(ex)) : null
    this.bandMesh.visible = !!ex.band
    this.frame = ex.frame ?? DEFAULT_FRAME
    this.target.set(...this.frame.target)
    this.band.restLength = 0
    this.paintMuscles()
    this.drawFrame()
  }
  /**
   * Природна довжина резинки: підбирається так, щоб вона була ледь натягнута в тому положенні циклу, де шлях найкоротший,
   * і розтягувалась більше там, де довший (так резинку й підбирають). Рахуємо прогоном циклу по фазах (статичне усталення).
   * Інакше довжина «за першим кадром» дає слабину в іншій фазі, і резинка провисає або сповзає з тіла.
   */
  private calibrate(ex: Exercise3D): Record<string, number> | null {
    if (!ex.band) return null
    const probe = new BandPath(ex.band, this.collider)
    const min: Record<string, number> = {}
    const N = 20
    for (let i = 0; i < N; i++) {
      this.rig.apply(samplePose(ex, i / N)); this.avatar.updateMatrixWorld(true); this.collider.update()
      probe.reset(); probe.points(this.rig, 0)
      for (const [k, L] of Object.entries(probe.lengths())) min[k] = Math.min(min[k] ?? Infinity, L)
    }
    const out: Record<string, number> = {}
    for (const k of Object.keys(min)) out[k] = min[k] * 0.95
    return out
  }

  setHighlight(on: boolean) { this.highlight = on; this.paintMuscles(); this.requestRender() }
  setPreset(p: CameraPreset, fly = true) { this.preset = p; this.refit(fly) }
  resetView() { this.refit(true) }
  setActive(a: boolean) { this.active = a; this.last = 0; if (a) this.requestRender() }

  attach(host: HTMLElement) {
    this.host = host
    host.appendChild(this.renderer.domElement)
    this.ro = new ResizeObserver(() => this.resize(false))
    this.ro.observe(host)
    this.resize(true)
    this.render()                // перший кадр одразу, синхронно — постер можна ховати
    this.requestRender()
  }

  detach() {
    cancelAnimationFrame(this.raf); this.raf = 0
    this.ro?.disconnect(); this.ro = null
    this.renderer.domElement.remove()
    this.host = null
  }

  // ---- внутрішнє ----
  private paintMuscles() {
    if (!this.ex) return
    const col = this.body.geometry.attributes.color as THREE.BufferAttribute
    const masks = [...this.ex.primaryMuscles, ...this.ex.secondaryMuscles].map((m) => muscleMask(this.restPos, m))
    const c = new THREE.Color()
    for (let i = 0; i < this.restPos.count; i++) {
      let m = 0
      if (this.highlight) for (const k of masks) m = Math.max(m, k[i])
      c.copy(BODY).lerp(MUSCLE, m)
      col.setXYZ(i, c.r, c.g, c.b)
    }
    col.needsUpdate = true
  }

  /** dt — час кадру для фізики резинки (0 — «усталити» без руху: перемотування, перший кадр). */
  private drawFrame(dt = 0) {
    if (!this.ex) return
    this.rig.apply(samplePose(this.ex, this.phase))
    this.avatar.updateMatrixWorld(true)
    if (this.path) {
      this.collider.update()
      const pts = this.path.points(this.rig, dt)
      this.lastBand = pts
      this.band.restLength = this.path.restLength   // справжня довжина у спокої: розтяг (товщина резинки) рахується від неї
      this.band.update(pts, BAND, BAND, this.path.elastic, 0.012, this.path.closed)
    }
  }

  private resize(initial: boolean) {
    const h = this.host
    if (!h || !h.clientWidth || !h.clientHeight) return
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setSize(h.clientWidth, h.clientHeight, false)
    this.camera.aspect = h.clientWidth / h.clientHeight
    this.camera.updateProjectionMatrix()
    this.refit(!initial, initial)
    this.render()
  }

  /** Дистанція камери підбирається так, щоб аватар завжди влазив у кадр, незалежно від пропорцій екрана. */
  private refit(fly: boolean, snap = false) {
    const t = Math.tan((this.camera.fov * Math.PI) / 360)
    this.fit = Math.max(this.frame.halfH / t, this.frame.halfW / (t * this.camera.aspect))
    this.goal.copy(DIRS[this.preset]).normalize().multiplyScalar(this.fit).add(this.target)
    this.controls.minDistance = this.fit * 0.4; this.controls.maxDistance = this.fit * 1.35
    if (snap || !fly) { this.camera.position.copy(this.goal); this.controls.target.copy(this.target); this.controls.update(); this.flying = false }
    else { this.flying = true; this.requestRender() }
  }

  /** Лише для розробки: програє 2 цикли руху з фізикою в реальному часі (без рендера); міряє просвіт на другому. */
  runCycle(fps = 60, every = 5) {
    const ex = this.ex; if (!ex || !this.path) return null
    const frames = Math.round(ex.duration * fps)
    this.frozen = false; this.path.reset(); this.phase = 0; this.drawFrame(0)
    let min = 9, at = '', maxStretch = 0; const t0 = performance.now()
    for (let pass = 0; pass < 2; pass++) {
      for (let f = 0; f < frames; f++) {
        this.phase = f / frames; this.drawFrame(1 / fps)
        if (pass === 1 && f % every === 0) { const c = this.bandClearance(); if (c && c.mm < min) { min = c.mm; at = `фаза ${(f / frames).toFixed(2)} @${c.at}` } }
        maxStretch = Math.max(maxStretch, this.path.elastic / (this.path.restLength || 1))
      }
    }
    const ms = (performance.now() - t0) / (2 * frames)
    return { minClearanceMm: min, at, maxStretch: +maxStretch.toFixed(2), avgFrameMsInclClearance: +ms.toFixed(2) }
  }

  /** Лише для розробки: мінімальна відстань від центру резинки до справжніх вершин тіла (мм), кисті виключено. */
  bandClearance() {
    if (!this.lastBand.length) return null
    const v = new THREE.Vector3(), verts: THREE.Vector3[] = []
    this.avatar.updateMatrixWorld(true); this.body.skeleton.update()
    const hl = this.rig.point('hand_l', [0, 0, 0]), hr = this.rig.point('hand_r', [0, 0, 0]), fl = this.rig.point('foot_l', [0, 0, 0]), fr = this.rig.point('foot_r', [0, 0, 0])
    for (let i = 0; i < this.body.geometry.attributes.position.count; i++) { this.body.getVertexPosition(i, v).applyMatrix4(this.body.matrixWorld); verts.push(v.clone()) }
    let best = 9, at = ''
    for (const p of this.lastBand) {
      if (p.y < 0.03) continue                         // ділянка на підлозі
      if (this.ex?.band?.anchor !== 'knee-loop' && (p.distanceTo(hl) < 0.24 || p.distanceTo(hr) < 0.24)) continue   // обмотка навколо кулаків (кінематична)
      if (this.ex?.band && ['under-feet', 'around-feet'].includes(this.ex.band.anchor) && (p.distanceTo(fl) < 0.14 || p.distanceTo(fr) < 0.14)) continue   // кріплення біля стоп (кінематичне)
      for (const q of verts) { const d = p.distanceTo(q); if (d < best) { best = d; at = `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}` } }
    }
    return { mm: +(best * 1000).toFixed(1), at }
  }

  /** Лише для розробки: чи сфери колайдера лежать на тілі в поточній позі (відстань до найближчої вершини, мм). */
  colliderCheck() {
    const v = new THREE.Vector3(), verts: THREE.Vector3[] = []
    this.avatar.updateMatrixWorld(true); this.body.skeleton.update(); this.collider.update()
    for (let i = 0; i < this.body.geometry.attributes.position.count; i++) { this.body.getVertexPosition(i, v).applyMatrix4(this.body.matrixWorld); verts.push(v.clone()) }
    return this.collider.selfCheck(verts)
  }

  /** Лише для розробки: найближчі до тіла точки резинки: відстань до сфер колайдера й до справжніх вершин (мм). */
  debugBand(k = 6) {
    const v = new THREE.Vector3(), verts: THREE.Vector3[] = []
    this.avatar.updateMatrixWorld(true); this.body.skeleton.update()
    for (let i = 0; i < this.body.geometry.attributes.position.count; i++) { this.body.getVertexPosition(i, v).applyMatrix4(this.body.matrixWorld); verts.push(v.clone()) }
    const rows = this.lastBand.map((p, i) => {
      let dv = 9; for (const q of verts) dv = Math.min(dv, p.distanceTo(q))
      return { i, p: `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`, sphere: +(this.collider.distance(p) * 1000).toFixed(1), vert: +(dv * 1000).toFixed(1) }
    })
    return { n: rows.length, spheres: this.collider.n, worst: rows.sort((a, b) => a.vert - b.vert).slice(0, k) }
  }

  /** Лише для розробки: підсвітити задані м'язи (перевірка розмітки). */
  debugPaint(ids: MuscleId[]) {
    const col = this.body.geometry.attributes.color as THREE.BufferAttribute
    const masks = ids.map((m) => muscleMask(this.restPos, m))
    const c = new THREE.Color()
    for (let i = 0; i < this.restPos.count; i++) { let m = 0; for (const k of masks) m = Math.max(m, k[i]); c.copy(BODY).lerp(MUSCLE, m); col.setXYZ(i, c.r, c.g, c.b) }
    col.needsUpdate = true; this.requestRender()
  }

  /** Лише для розробки: найнижча й найвища точка тіла (з урахуванням skinning), щоб перевіряти контакт з підлогою. */
  debug() {
    const v = new THREE.Vector3(); let minY = 9, maxY = -9, minZ = 9, maxZ = -9
    const n = this.body.geometry.attributes.position.count
    this.avatar.updateMatrixWorld(true); this.body.skeleton.update()
    for (let i = 0; i < n; i++) { this.body.getVertexPosition(i, v).applyMatrix4(this.body.matrixWorld); minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y); minZ = Math.min(minZ, v.z); maxZ = Math.max(maxZ, v.z) }
    return { minY: +minY.toFixed(3), maxY: +maxY.toFixed(3), minZ: +minZ.toFixed(3), maxZ: +maxZ.toFixed(3) }
  }

  requestRender() { if (!this.raf && this.host) this.raf = requestAnimationFrame(this.tick) }

  private render() { this.renderer.render(this.scene, this.camera) }

  private tick = (t: number) => {
    this.raf = 0
    if (!this.host) return
    const dt = this.last ? Math.min((t - this.last) / 1000, 0.1) : 0
    this.last = t
    if (this.active && !this.frozen && this.ex) { this.phase = (this.phase + dt / this.ex.duration) % 1; this.drawFrame(dt) }
    if (this.flying) {
      this.camera.position.lerp(this.goal, 0.16)
      this.controls.target.lerp(this.target, 0.16)
      this.controls.update()
      if (this.camera.position.distanceTo(this.goal) < 0.01) { this.camera.position.copy(this.goal); this.flying = false }
    }
    this.render()
    if ((this.active && !this.frozen) || this.flying) this.raf = requestAnimationFrame(this.tick)
  }
}

let instance: Promise<Engine> | null = null
let ready: Engine | null = null
/** Один рушій на додаток; створюється при першому зверненні (зазвичай — у простої, див. preload3D). */
export const getEngine = () => (instance ??= Engine.create().then((e) => (ready = e)).catch((e) => { instance = null; throw e }))
/** Рушій, якщо він уже створений (підвантаження наперед відпрацювало) — тоді вправа підключається синхронно. */
export const getEngineSync = () => ready
