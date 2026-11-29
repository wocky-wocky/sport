import type { MuscleId } from './muscles'
import type { IkEnd, IkTarget, Pose } from './rig'

export type CameraPreset = 'front' | 'side' | 'threeQuarter' | 'back'

type V3 = [number, number, number]

/** Як резинка кріпиться. Кисті завжди тримають кінці (обмотка навколо кулака), крім петлі на ногах. */
export type BandSpec =
  | { anchor: 'under-feet' }                 // кінці в руках, середина під обома стопами (стоячи)
  | { anchor: 'between-hands'; rest?: number } // резинка між кулаками (розведення); rest — довжина у спокої, м (типово з калібрування)
  | { anchor: 'fixed-point'; point: V3 }     // обидва кінці йдуть до однієї нерухомої точки (верхній якір)
  | { anchor: 'around-back' }                // резинка за спиною, кінці в руках (віджимання з резинкою)
  | { anchor: 'around-feet' }                // сидячи: петля навколо обох стоп, кінці в руках
  | { anchor: 'knee-loop' }                  // петля навколо стегон над колінами (без рук)

/** Кадрування камери: центр і половини розмірів сцени (метри). Для лежачих поз потрібне інше, ніж для стоячих. */
export interface Frame { target: V3; halfW: number; halfH: number }

export interface Keyframe { t: number; pose: Pose }

/** Усе, що потрібно переглядачу, щоб показати вправу. Нова вправа = новий запис тут. */
export interface Exercise3D {
  /** збігається з id у src/data/exercises.ts */
  id: string
  primaryMuscles: MuscleId[]
  secondaryMuscles: MuscleId[]
  /** null — вправа без резинки (власна вага) */
  band: BandSpec | null
  cameraPreset: CameraPreset
  /** типово — стоячий персонаж на повний зріст */
  frame?: Frame
  /** CSS aspect-ratio блоку; типово '4 / 5' (портрет). Для лежачих поз — ширший. */
  aspect?: string
  /** секунд на одне повторення */
  duration: number
  /** t у 0..1; перший і останній кадри мають збігатися — тоді цикл без ривка */
  keyframes: Keyframe[]
}

// Базова стійка: з T-пози (так змодельований аватар) опускаємо руки вздовж тулуба.
// Постава: «м'які» коліна (≈13° згину замість повністю розігнутих), корпус вертикально, лікті притиснуті до боків.
const STAND: NonNullable<Pose['bones']> = {
  // ноги: стегно вперед на 8°, гомілка назад на 5° → згин коліна 13°; стопа компенсує, щоб підошва лежала рівно
  thigh_l: [-8, 0, 0], thigh_r: [-8, 0, 0],
  calf_l: [13, 0, 0], calf_r: [13, 0, 0],
  foot_l: [-5, 0, 0], foot_r: [-5, 0, 0],
  clavicle_l: [0, 0, -4], clavicle_r: [0, 0, 4],
  upperarm_l: [-2, 0, -86], upperarm_r: [-2, 0, 86],
  lowerarm_l: [-6, 0, 0], lowerarm_r: [-6, 0, 0],
}

/** Стиснутий кулак: згинаємо фаланги навколо локальної осі Z кістки (знак — залежно від сторони). */
const fist = (amount: number): NonNullable<Pose['local']> => {
  const out: NonNullable<Pose['local']> = {}
  for (const side of ['l', 'r'] as const) {
    const sg = side === 'l' ? -1 : 1
    for (const f of ['index', 'middle', 'ring', 'pinky']) {
      out[`${f}_01_${side}`] = [0, 0, sg * 75 * amount]
      out[`${f}_02_${side}`] = [0, 0, sg * 95 * amount]
      out[`${f}_03_${side}`] = [0, 0, sg * 65 * amount]
    }
    // великий палець — поверх зігнутих пальців
    out[`thumb_01_${side}`] = [0, sg * 25 * amount, sg * 20 * amount]
    out[`thumb_02_${side}`] = [0, 0, sg * 40 * amount]
    out[`thumb_03_${side}`] = [0, 0, sg * 40 * amount]
  }
  return out
}

const curl = (elbow: number, supination: number): NonNullable<Pose['bones']> => ({
  ...STAND,
  lowerarm_l: [-elbow, supination, 0],
  lowerarm_r: [-elbow, -supination, 0],
})

// таз трохи нижче й назад — так стопи лишаються на місці при зігнутих колінах (розраховано чисельно)
const HIPS: [number, number, number] = [0, -0.0104, -0.0201]
const bottom: Pose = { bones: curl(8, 80), local: fist(0.9), hips: HIPS }
const top: Pose = { bones: curl(142, 80), local: fist(0.9), hips: HIPS }


// ───────── Спільні заготовки для нових вправ ─────────
/** Стопи в землі на заданій ширині (півширина в метрах від осі). Коліна й таз підлаштовуються самі (IK). */
const feet = (half = 0.114, kneeOut = 0.12): NonNullable<Pose['ik']> => ({
  foot_l: { t: [half, 0.086, -0.088], pole: [kneeOut, 0, 1] }, foot_r: { t: [-half, 0.086, -0.088], pole: [-kneeOut, 0, 1] },
})
/** «М'які» коліна: таз трохи нижче й назад, тоді IK зігне коліна приблизно на 10-15°. */
const SOFT: [number, number, number] = [0, -0.012, -0.016]
/** Кулаки: пальці стиснуті навколо резинки. */
const FIST = fist(0.9)
/** Мітка руки відносно плеча у світових осях: кисть висить/тягнеться від плеча на цей зсув. */
const hand = (side: 'l' | 'r', off: [number, number, number], pole?: [number, number, number]): NonNullable<Pose['ik']> => {
  const sg = side === 'l' ? 1 : -1
  return { [`hand_${side}`]: { attach: `upperarm_${side}`, follow: 'world', t: [off[0] * sg, off[1], off[2]], pole: pole ? [pole[0] * sg, pole[1], pole[2]] : undefined } }
}
const hands = (off: [number, number, number], pole?: [number, number, number]): NonNullable<Pose['ik']> => ({ ...hand('l', off, pole), ...hand('r', off, pole) })

// Жим над головою: кулаки біля плечей → прямі руки над головою
const PRESS_ARMS: NonNullable<Pose['bones']> = { lowerarm_l: [0, 70, 0], lowerarm_r: [0, -70, 0] }
const PRESS_BOTTOM: Pose = { bones: PRESS_ARMS, local: FIST, hips: SOFT, ik: { ...feet(), ...hands([-0.03, -0.04, 0.17], [0.35, -1, 0.15]) } }
const PRESS_TOP: Pose = { bones: PRESS_ARMS, local: FIST, hips: SOFT, ik: { ...feet(), ...hands([-0.06, 0.47, 0.03], [0.35, -0.5, 0.2]) } }

// Присідання з резинкою: кулаки біля плечей (прив'язані до тулуба), стопи на ширині плечей
const SQ_HANDS: NonNullable<Pose['ik']> = {
  hand_l: { attach: 'spine_03', t: [0.19, 0.08, 0.2], pole: [0.3, -1, 0.3] },
  hand_r: { attach: 'spine_03', t: [-0.19, 0.08, 0.2], pole: [-0.3, -1, 0.3] },
}
const SQ_ARMS: NonNullable<Pose['bones']> = { lowerarm_l: [0, 70, 0], lowerarm_r: [0, -70, 0] }
const SQ_TOP: Pose = { bones: SQ_ARMS, local: FIST, hips: SOFT, ik: { ...feet(0.15, 0.3), ...SQ_HANDS } }
const SQ_BOTTOM: Pose = {
  bones: {
    ...SQ_ARMS,
    spine_01: [13, 0, 0], spine_02: [10, 0, 0], spine_03: [6, 0, 0],   // нахил корпусу ≈ 29°, спина пряма
    neck_01: [-12, 0, 0], Head: [-8, 0, 0],                             // погляд уперед
  },
  local: FIST, hips: [0, -0.4, -0.24], ik: { ...feet(0.15, 0.3), ...SQ_HANDS },
}

// Румунська станова тяга: стоїмо на резинці, нахил від тазу з прямою спиною, прямі руки ковзають по ногах
const DL_ARMS: NonNullable<Pose['bones']> = { lowerarm_l: [0, -70, 0], lowerarm_r: [0, 70, 0] }   // хват зверху (долоні до ніг)
const DL_TOP: Pose = { bones: DL_ARMS, local: FIST, hips: SOFT, ik: { ...feet(0.13, 0.12), ...hands([-0.05, -0.47, 0.07]) } }
const DL_BOTTOM: Pose = {
  bones: { ...DL_ARMS, pelvis: [62, 0, 0], neck_01: [-22, 0, 0], Head: [-14, 0, 0] },
  local: FIST, hips: [0, -0.13, -0.3], ik: { ...feet(0.13, 0.12), ...hands([-0.05, -0.46, 0.0]) },
}

// Розгинання на трицепс (верхній якір): лікті притиснуті, передпліччя розгинаються вниз
const TRI_ARMS: NonNullable<Pose['bones']> = { lowerarm_l: [0, -70, 0], lowerarm_r: [0, 70, 0], spine_01: [3, 0, 0], spine_02: [3, 0, 0], spine_03: [3, 0, 0] }
const TRI_ANCHOR: [number, number, number] = [0, 2.15, 0.45]
const TRI_TOP: Pose = { bones: TRI_ARMS, local: FIST, hips: SOFT, ik: { ...feet(0.12), ...hands([-0.04, -0.2, 0.25], [0.12, -0.3, -1]) } }
const TRI_BOTTOM: Pose = { bones: TRI_ARMS, local: FIST, hips: SOFT, ik: { ...feet(0.12), ...hands([-0.07, -0.47, 0.06], [0.12, -0.3, -1]) } }

// Тяга зверху (верхній якір): прямі руки вгору → лікті вниз-назад, кулаки до грудей
const PD_ARMS: NonNullable<Pose['bones']> = { lowerarm_l: [0, -70, 0], lowerarm_r: [0, 70, 0] }
const PD_ANCHOR: [number, number, number] = [0, 2.35, 0.3]
const PD_TOP: Pose = { bones: PD_ARMS, local: FIST, hips: SOFT, ik: { ...feet(0.13), ...hands([0.15, 0.45, 0.1], [0.3, -0.6, -0.2]) } }
const PD_BOTTOM: Pose = {
  bones: { ...PD_ARMS, spine_01: [-3, 0, 0], spine_02: [-3, 0, 0], spine_03: [-2, 0, 0] },
  local: FIST, hips: SOFT, ik: { ...feet(0.13), ...hands([0.06, -0.12, 0.13], [0.5, -1, -0.5]) },
}

// Розведення резинки: руки перед грудьми (кисті трохи ширше плечей) → у сторони з легко зігнутими ліктями; розтяг ≈ 2.5×
const PA_ARMS: NonNullable<Pose['bones']> = { lowerarm_l: [0, -70, 0], lowerarm_r: [0, 70, 0] }
const PA_CLOSE: Pose = { bones: PA_ARMS, local: FIST, hips: SOFT, ik: { ...feet(0.12), ...hands([0.05, -0.04, 0.46], [0, -0.3, -1]) } }
const PA_WIDE: Pose = { bones: PA_ARMS, local: FIST, hips: SOFT, ik: { ...feet(0.12), ...hands([0.38, -0.04, 0.0], [0, -0.3, -1]) } }

// Тяга до пояса сидячи: ноги прямо, резинка навколо стоп, лікті назад
const ROW_SIT: [number, number, number] = [0, -0.836, 0]
const ROW_LEGS: NonNullable<Pose['ik']> = {
  foot_l: { t: [0.12, 0.08, 0.8], pole: [0, 1, 0], orient: [-70, 0, 0] },
  foot_r: { t: [-0.12, 0.08, 0.8], pole: [0, 1, 0], orient: [-70, 0, 0] },
}
const ROW_START: Pose = { bones: { spine_01: [8, 0, 0], spine_02: [6, 0, 0], spine_03: [4, 0, 0] }, local: FIST, hips: ROW_SIT, ik: { ...ROW_LEGS, ...hands([-0.06, -0.1, 0.48], [0.3, -0.3, -1]) } }
const ROW_END: Pose = { bones: { spine_01: [-3, 0, 0], spine_02: [-3, 0, 0], spine_03: [-2, 0, 0] }, local: FIST, hips: ROW_SIT, ik: { ...ROW_LEGS, ...hands([-0.04, -0.27, 0.05], [0.4, -0.2, -1]) } }

// ───────── Лежачі пози: віджимання, планка, міст ─────────
/**
 * Тіло «дошкою»: φ — нахил від вертикалі (90° = горизонтально), обертання навколо носків.
 * Зсув таза (y, z) для кожного кута ВІДКАЛІБРОВАНО по справжній сітці моделі (`_assets/tools/plankcal.ts`):
 * при цих значеннях найнижча точка стоп = 0, а м'яч стопи стоїть в одній точці (z = −0.72) на всьому діапазоні кутів.
 * Тому кут можна плавно міняти (віджимання, дихання в планці), і тіло обертається навколо носків, не відриваючись від підлоги.
 */
const FOOT_DORSI = 25   // згин стопи на носках (носок угору відносно гомілки), градуси
const PLANK_TABLE: [number, number, number][] = [
  [64, -0.4118, 0.0522], [66, -0.4362, 0.0686], [68, -0.4613, 0.0841], [70, -0.4869, 0.0987], [72, -0.5132, 0.1123],
  [74, -0.5399, 0.125], [76, -0.5672, 0.1367], [78, -0.5949, 0.1474], [80, -0.623, 0.1571], [82, -0.6516, 0.1657],
  [84, -0.6805, 0.1734], [86, -0.7097, 0.18], [88, -0.7387, 0.1856], [90, -0.7679, 0.1901], [92, -0.7973, 0.1936],
]
export function plankPose(phi: number): { bones: NonNullable<Pose['bones']>; hips: V3 } {
  const t = PLANK_TABLE
  const x = Math.min(t[t.length - 1][0], Math.max(t[0][0], phi))
  let i = 0
  while (i < t.length - 2 && x > t[i + 1][0]) i++
  const u = (x - t[i][0]) / (t[i + 1][0] - t[i][0])
  const y = t[i][1] + (t[i + 1][1] - t[i][1]) * u, z = t[i][2] + (t[i + 1][2] - t[i][2]) * u
  // голова в лінію з хребтом, погляд на підлогу трохи попереду (≈ 25° від «прямо вниз»): шия вигинається лише на φ−65°
  const E = Math.max(0, phi - 65)
  return {
    bones: { pelvis: [phi, 0, 0], foot_l: [-FOOT_DORSI, 0, 0], foot_r: [-FOOT_DORSI, 0, 0], neck_01: [-0.4 * E, 0, 0], Head: [-0.6 * E, 0, 0] },
    hips: [0, y, z],
  }
}
/** Долоні на підлозі: ціль для зап'ястя (кисть сидить на ≈7.7 см нижче зап'ястя, тож зап'ястя на цій висоті кладе долоню рівно). */
const WRIST_FLOOR = 0.077
const flatHands = (y: number, z: number, x: number, pole: V3): NonNullable<Pose['ik']> => ({
  hand_l: { t: [x, y, z], pole: [pole[0], pole[1], pole[2]], orient: [0, -90, 0] },
  hand_r: { t: [-x, y, z], pole: [-pole[0], pole[1], pole[2]], orient: [0, 90, 0] },
})
/** Віджимання: верх φ=75° (руки майже прямі), низ φ=88° (груди на ≈5 см від підлоги). Долоні нерухомі, трохи попереду плечей на верху. */
const PU_HANDS = flatHands(WRIST_FLOOR, 0.6, 0.24, [0.9, 0.2, -1])   // лікті назад і трохи вбік (≈ 40° від тулуба)
const PU_TOP: Pose = { plank: 75, ik: PU_HANDS }
const PU_BOTTOM: Pose = { plank: 88, ik: PU_HANDS }

// Планка на передпліччях: φ=86°; «дихання» — зміна кута на ≈ 0.8°
const plankHands = (): NonNullable<Pose['ik']> => ({
  hand_l: { t: [0.15, WRIST_FLOOR, 0.88], pole: [0, -1, 0], orient: [0, -90, 0] },
  hand_r: { t: [-0.15, WRIST_FLOOR, 0.88], pole: [0, -1, 0], orient: [0, 90, 0] },
})
const PLANK_A: Pose = { plank: 86, ik: plankHands() }
const PLANK_B: Pose = { plank: 85.2, ik: plankHands() }

// Сідничний міст: лежачи на спині, стопи біля таза, таз угору
const BR_FEET: NonNullable<Pose['ik']> = {
  foot_l: { t: [0.14, 0.086, 0.45], pole: [0.1, 1, 0.3] },
  foot_r: { t: [-0.14, 0.086, 0.45], pole: [-0.1, 1, 0.3] },
}
// руки вздовж тіла (як у стоячій позі, вони лягають поруч із тулубом)
// (повороти задано навколо світових осей, тому лежачи руки відводимо вздовж тіла поворотом навколо вертикалі)
const BR_ARMS: NonNullable<Pose['bones']> = { upperarm_l: [0, -80, 0], upperarm_r: [0, 80, 0] }
const BR_DOWN: Pose = { bones: { ...BR_ARMS, pelvis: [-90, 0, 0], neck_01: [6, 0, 0] }, hips: [0, -0.834, 0.043], ik: BR_FEET }
// таз ВИЩЕ за плечі: повертаємо далі за горизонталь (−118°), а спина вирівнюється поворотом хребта
const BR_UP: Pose = {
  bones: { ...BR_ARMS, pelvis: [-118, 0, 0], spine_01: [10, 0, 0], spine_02: [10, 0, 0], spine_03: [8, 0, 0], neck_01: [8, 0, 0] },
  hips: [0, -0.59, -0.037], ik: BR_FEET,
}

export const EXERCISES_3D: Exercise3D[] = [
  {
    id: 'band-curl',
    primaryMuscles: ['biceps'],
    secondaryMuscles: ['forearms'],
    band: { anchor: 'under-feet' },
    cameraPreset: 'threeQuarter',
    duration: 5,
    keyframes: [
      { t: 0, pose: bottom },     // руки внизу
      { t: 0.3, pose: top },      // підйом ≈ 1.5 с
      { t: 0.4, pose: top },      // пауза вгорі ≈ 0.5 с, стиснути біцепс
      { t: 1, pose: bottom },     // повільне опускання ≈ 3 с (негативна фаза — половина користі)
    ],
  },
  {
    id: 'band-press',
    primaryMuscles: ['deltoids'],
    secondaryMuscles: ['triceps', 'traps'],
    band: { anchor: 'under-feet' },
    cameraPreset: 'threeQuarter',
    frame: { target: [0, 1.0, 0], halfW: 0.62, halfH: 1.12 },
    duration: 5,
    keyframes: [
      { t: 0, pose: PRESS_BOTTOM },
      { t: 0.28, pose: PRESS_TOP },      // жим вгору ≈ 1.4 с
      { t: 0.38, pose: PRESS_TOP },      // пауза вгорі
      { t: 0.92, pose: PRESS_BOTTOM },   // повільне опускання ≈ 2.7 с
      { t: 1, pose: PRESS_BOTTOM },
    ],
  },
  {
    id: 'band-squat',
    primaryMuscles: ['quads', 'glutes'],
    secondaryMuscles: ['hamstrings', 'lowerback'],
    band: { anchor: 'under-feet' },
    cameraPreset: 'side',
    frame: { target: [0, 0.95, 0], halfW: 0.7, halfH: 1.05 },
    duration: 5,
    keyframes: [
      { t: 0, pose: SQ_TOP },
      { t: 0.4, pose: SQ_BOTTOM },     // присід ≈ 2 с
      { t: 0.48, pose: SQ_BOTTOM },    // коротка пауза внизу
      { t: 0.9, pose: SQ_TOP },        // підйом ≈ 2 с
      { t: 1, pose: SQ_TOP },
    ],
  },
  {
    id: 'band-deadlift',
    primaryMuscles: ['hamstrings', 'glutes'],
    secondaryMuscles: ['lowerback', 'forearms'],
    band: { anchor: 'under-feet' },
    cameraPreset: 'side',
    frame: { target: [0, 0.9, 0], halfW: 0.75, halfH: 1.0 },
    duration: 5.5,
    keyframes: [
      { t: 0, pose: DL_TOP },
      { t: 0.4, pose: DL_BOTTOM },     // нахил назад-вниз ≈ 2.2 с, спина пряма
      { t: 0.48, pose: DL_BOTTOM },
      { t: 0.92, pose: DL_TOP },       // підйом рухом таза вперед
      { t: 1, pose: DL_TOP },
    ],
  },
  {
    id: 'band-triceps',
    primaryMuscles: ['triceps'],
    secondaryMuscles: ['forearms'],
    band: { anchor: 'fixed-point', point: TRI_ANCHOR },
    cameraPreset: 'side',
    frame: { target: [0, 1.05, 0.15], halfW: 0.75, halfH: 1.2 },
    duration: 4.5,
    keyframes: [
      { t: 0, pose: TRI_TOP },
      { t: 0.28, pose: TRI_BOTTOM },     // розгинання вниз ≈ 1.3 с
      { t: 0.38, pose: TRI_BOTTOM },     // стиснути трицепс
      { t: 0.92, pose: TRI_TOP },        // повільне повернення ≈ 2.4 с
      { t: 1, pose: TRI_TOP },
    ],
  },
  {
    id: 'band-pulldown',
    primaryMuscles: ['lats'],
    secondaryMuscles: ['biceps', 'rhomboids'],
    band: { anchor: 'fixed-point', point: PD_ANCHOR },
    cameraPreset: 'threeQuarter',
    frame: { target: [0, 1.15, 0.1], halfW: 0.65, halfH: 1.3 },
    duration: 5,
    keyframes: [
      { t: 0, pose: PD_TOP },
      { t: 0.32, pose: PD_BOTTOM },      // тяга ≈ 1.6 с, лікті вниз і назад
      { t: 0.42, pose: PD_BOTTOM },
      { t: 0.92, pose: PD_TOP },         // контрольоване повернення
      { t: 1, pose: PD_TOP },
    ],
  },
  {
    id: 'band-pullapart',
    primaryMuscles: ['reardelts', 'rhomboids'],
    secondaryMuscles: ['traps'],
    band: { anchor: 'between-hands' },
    cameraPreset: 'front',
    frame: { target: [0, 1.2, 0.1], halfW: 0.85, halfH: 0.75 },
    duration: 4,
    keyframes: [
      { t: 0, pose: PA_CLOSE },
      { t: 0.3, pose: PA_WIDE },         // розвести ≈ 1.2 с, звести лопатки
      { t: 0.4, pose: PA_WIDE },
      { t: 0.92, pose: PA_CLOSE },
      { t: 1, pose: PA_CLOSE },
    ],
  },
  {
    id: 'band-row',
    primaryMuscles: ['lats', 'rhomboids'],
    secondaryMuscles: ['reardelts', 'biceps'],
    band: { anchor: 'around-feet' },
    cameraPreset: 'side',
    frame: { target: [0, 0.6, 0.35], halfW: 0.7, halfH: 0.75 },
    duration: 4.5,
    keyframes: [
      { t: 0, pose: ROW_START },
      { t: 0.3, pose: ROW_END },         // тяга до пояса ≈ 1.3 с
      { t: 0.4, pose: ROW_END },         // стиснути лопатки
      { t: 0.92, pose: ROW_START },
      { t: 1, pose: ROW_START },
    ],
  },
  {
    id: 'pushup',
    primaryMuscles: ['chest', 'triceps'],
    secondaryMuscles: ['deltoids', 'abs'],
    band: null,
    cameraPreset: 'side',
    aspect: '1 / 1',
    frame: { target: [0, 0.4, 0.07], halfW: 1.1, halfH: 0.7 },
    duration: 4,
    keyframes: [
      { t: 0, pose: PU_TOP },
      { t: 0.4, pose: PU_BOTTOM },     // опускання ≈ 1.6 с
      { t: 0.46, pose: PU_BOTTOM },
      { t: 0.85, pose: PU_TOP },       // жим вгору ≈ 1.6 с
      { t: 1, pose: PU_TOP },
    ],
  },
  {
    id: 'band-pushup',
    primaryMuscles: ['chest', 'triceps'],
    secondaryMuscles: ['deltoids', 'abs'],
    band: { anchor: 'around-back' },
    cameraPreset: 'side',
    aspect: '1 / 1',
    frame: { target: [0, 0.4, 0.07], halfW: 1.1, halfH: 0.7 },
    duration: 4,
    keyframes: [
      { t: 0, pose: PU_TOP },
      { t: 0.4, pose: PU_BOTTOM },
      { t: 0.46, pose: PU_BOTTOM },
      { t: 0.85, pose: PU_TOP },
      { t: 1, pose: PU_TOP },
    ],
  },
  {
    id: 'plank',
    primaryMuscles: ['abs'],
    secondaryMuscles: ['lowerback', 'deltoids', 'glutes'],
    band: null,
    cameraPreset: 'side',
    aspect: '1 / 1',
    frame: { target: [0, 0.3, 0.1], halfW: 1.15, halfH: 0.6 },
    duration: 4,
    keyframes: [
      { t: 0, pose: PLANK_A },
      { t: 0.5, pose: PLANK_B },       // утримання: лише легке дихання
      { t: 1, pose: PLANK_A },
    ],
  },
  {
    id: 'band-bridge',
    primaryMuscles: ['glutes'],
    secondaryMuscles: ['hamstrings', 'lowerback'],
    band: { anchor: 'knee-loop' },
    cameraPreset: 'side',
    aspect: '1 / 1',
    frame: { target: [0, 0.3, -0.12], halfW: 0.95, halfH: 0.6 },
    duration: 4.5,
    keyframes: [
      { t: 0, pose: BR_DOWN },
      { t: 0.3, pose: BR_UP },         // підйом таза ≈ 1.4 с
      { t: 0.42, pose: BR_UP },        // стиснути сідниці
      { t: 0.92, pose: BR_DOWN },
      { t: 1, pose: BR_DOWN },
    ],
  },
]

export const get3D = (id: string) => EXERCISES_3D.find((e) => e.id === id)

/** Пози між ключовими кадрами інтерполюються косинусом: швидкість у кадрах = 0, цикл плавний. */
export function samplePose(ex: Exercise3D, phase: number): Pose {
  const ks = ex.keyframes
  const p = ((phase % 1) + 1) % 1
  let i = 0
  while (i < ks.length - 2 && p > ks[i + 1].t) i++
  const a = ks[i], b = ks[i + 1]
  const u = Math.min(1, Math.max(0, (p - a.t) / (b.t - a.t || 1)))
  const k = 0.5 - 0.5 * Math.cos(Math.PI * u)
  const names = new Set([...Object.keys(a.pose.bones ?? {}), ...Object.keys(b.pose.bones ?? {})])
  const bones: Record<string, [number, number, number]> = {}
  for (const n of names) {
    const ra = a.pose.bones?.[n] ?? [0, 0, 0], rb = b.pose.bones?.[n] ?? [0, 0, 0]
    bones[n] = [ra[0] + (rb[0] - ra[0]) * k, ra[1] + (rb[1] - ra[1]) * k, ra[2] + (rb[2] - ra[2]) * k]
  }
  const locals: Record<string, [number, number, number]> = {}
  const lnames = new Set([...Object.keys(a.pose.local ?? {}), ...Object.keys(b.pose.local ?? {})])
  for (const n of lnames) {
    const ra = a.pose.local?.[n] ?? [0, 0, 0], rb = b.pose.local?.[n] ?? [0, 0, 0]
    locals[n] = [ra[0] + (rb[0] - ra[0]) * k, ra[1] + (rb[1] - ra[1]) * k, ra[2] + (rb[2] - ra[2]) * k]
  }
  const ha = a.pose.hips ?? [0, 0, 0], hb = b.pose.hips ?? [0, 0, 0]
  const l3 = (x: V3, y: V3): V3 => [x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k]
  let ik: Pose['ik']
  const ends = new Set([...Object.keys(a.pose.ik ?? {}), ...Object.keys(b.pose.ik ?? {})]) as Set<IkEnd>
  if (ends.size) {
    ik = {}
    for (const e of ends) {
      const A = (a.pose.ik?.[e] ?? b.pose.ik?.[e]) as IkTarget, B = (b.pose.ik?.[e] ?? A) as IkTarget
      ik[e] = {
        attach: A.attach, follow: A.follow,
        t: l3(A.t, B.t),
        pole: A.pole || B.pole ? l3((A.pole ?? B.pole) as V3, (B.pole ?? A.pole) as V3) : undefined,
        orient: A.orient || B.orient ? l3((A.orient ?? B.orient) as V3, (B.orient ?? A.orient) as V3) : undefined,
      }
    }
  }
  // «дошка»: кут інтерполюється, а зсув таза й положення стоп беруться з відкаліброваної таблиці для цього кута
  let hips = l3(ha, hb)
  const pa = a.pose.plank, pb = b.pose.plank
  if (pa !== undefined || pb !== undefined) {
    const phi = (pa ?? (pb as number)) + ((pb ?? (pa as number)) - (pa ?? (pb as number))) * k
    const pp = plankPose(phi)
    for (const n of Object.keys(pp.bones)) if (!(n in bones)) bones[n] = pp.bones[n]
    hips = [hips[0] + pp.hips[0], hips[1] + pp.hips[1], hips[2] + pp.hips[2]]
  }
  return { bones, local: locals, hips, ik }
}
