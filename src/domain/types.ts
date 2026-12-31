/** Доменні типи. Без React і без DOM — використовуються двигуном, сховищем і тестами. */

/** Локальна дата YYYY-MM-DD. */
export type Day = string

export type DayType = 'upper' | 'lower'
export type Metric = 'reps' | 'seconds'

export type MuscleId =
  | 'biceps' | 'triceps' | 'deltoids' | 'forearms' | 'chest' | 'abs'
  | 'lats' | 'traps' | 'rhomboids' | 'reardelts' | 'lowerback' | 'glutes' | 'quads' | 'hamstrings' | 'calves'

export type ExerciseId =
  | 'pushup' | 'band-row' | 'band-press' | 'band-pullapart' | 'band-curl' | 'band-triceps'
  | 'band-squat' | 'band-deadlift' | 'band-calf-raise' | 'plank'

export interface Variant { id: string; name: string; usesBand: boolean }
export type Side = 'left' | 'right'
/** Повторення по сторонах; null — сторону не виконано. */
export interface SideValues { left: number | null; right: number | null }
export interface Guide { technique: string[]; cue: string; safety: string[] }

export interface Setup {
  id: string
  name: string
  /** Сторони виконуються по черзі; ціль — на кожну. Лише для вправ на повторення. */
  unilateral?: boolean
  /** Ще не затверджено: програма не пропонує без режиму попереднього перегляду. */
  unapproved?: boolean
  /** Своя стартова резинка, якщо спосіб помітно важчий чи легший за інші. */
  startBand?: string
  /** Власна техніка, якщо загальна для вправи не підходить. */
  guide?: Guide
  /** Що приготувати перед кожною стороною. */
  sideHint?: Record<Side, string>
}

export interface Exercise {
  id: ExerciseId
  name: string
  day: DayType
  loadType: 'bodyweight' | 'band' | 'bodyweight-or-band'
  metric: Metric
  complexity: 'compound' | 'isolation' | 'hold'
  technique: string[]
  cue: string
  safety: string[]
  primary: MuscleId[]
  secondary: MuscleId[]
  equipment: string
  sets: number
  range: [number, number]
  /** З якої стандартної резинки почати тест: припущення для тренованої людини, далі вирішує результат. */
  startBand?: string
  restSec: number
  /** Орієнтовна тривалість одного повторення, с (лише для оцінки тривалості). */
  secPerRep: number
  /** Порядок важливості у скороченому режимі: менше — важливіше. */
  priority: number
  /** Від найлегшого до найважчого. */
  variants: Variant[]
  defaultVariant: string
  setups: Setup[]
  /** Ключ для media adapter (майбутні MP4). */
  mediaId: string
}

export interface Resistance { min: number | null; max: number | null; unit: 'kg' | 'lb'; conditions: string }

export interface Band {
  id: string
  name: string
  color: string
  maker: string
  lengthCm: number | null
  lengthKind: 'perimeter' | 'half-loop' | 'unknown'
  widthMm: number | null
  thicknessMm: number | null
  resistance: Resistance | null
  status: 'available' | 'unavailable' | 'archived'
  /** Фізичний стан гуми. Пошкоджену не пропонуємо в тренуваннях. */
  condition: 'unknown' | 'good' | 'worn' | 'damaged'
  photoId: string | null
  notes: string
  createdAt: string
}

export interface Load { variantId: string; bandId: string | null; setupId: string }

/** max/submax — (пере)калібрування; monthly — контрольний; heavier — тест важчого; return — контроль після перерви. */
export type TestType = 'max' | 'submax' | 'monthly' | 'heavier' | 'return'
export type Technique = 'good' | 'degraded'

export interface CalibrationRecord {
  id: string
  exerciseId: ExerciseId
  load: Load
  at: string
  date: Day
  /** Для односторонньої вправи — слабша зі сторін. */
  value: number
  /** Лише для односторонньої вправи. */
  sides?: Record<Side, number>
  metric: Metric
  testType: TestType
  conditions: { fullRom: boolean; controlledTempo: boolean; rested: boolean }
  technique: Technique
  notes: string
  workoutId: string | null
  /** Не порівнюється: тест заблоковано через біль або гуму після нього замінили. */
  excluded?: 'blocked' | 'equipment'
}

export interface PendingTest { load: Load; reason: 'heavier' | 'lighter' }

export interface ExerciseState {
  exerciseId: ExerciseId
  load: Load
  calibrationId: string
  /** Перше калібрування (від нього рахується адаптаційний період). */
  startDate: Day
  lastCalibrationDate: Day
  /** Цілі на повну кількість підходів. */
  targets: number[]
  successes: number
  failStreak: number
  topStreak: number
  techniqueStreak: number
  restBonusSec: number
  lastPerformed: Day | null
  /** Біль: вправа не планується, доки людина сама не підтвердить готовність повернутися. */
  painHold: boolean
  pendingTest: PendingTest | null
  testPostponedUntil: Day | null
  /** Успішні повні тренування поспіль, ще не «витрачені» на збільшення цілі. */
  successStreak: number
  /** Тимчасовий множник цілей після перерви чи болю. Постійні `targets` не змінює. */
  rampFactor: number | null
  /** До цієї дати тест важчого навантаження не планується (після невдалої спроби). */
  heavierBlockedUntil: Day | null
  /** Порадити повторне калібрування після безпечного повернення з довгої перерви. */
  recalibrationAdvised: boolean
  /** Обладнання змінилося — старе калібрування не годиться. */
  needsRecalibration: boolean
  /** Повернення після болю: доки не пройдено полегшене тренування, без тестів і перекалібрування. */
  painReturn: boolean
  /** Калібрування в непридатних умовах — попереднє, доки не буде придатного тесту. */
  provisional: boolean
}

export type ReasonCode =
  | 'CALIBRATED' | 'CALIBRATION_TOO_HARD' | 'CALIBRATION_TOO_EASY'
  | 'MONTHLY_RECALIBRATED' | 'HEAVIER_ACCEPTED' | 'HEAVIER_REJECTED' | 'LIGHTER_ACCEPTED'
  | 'INCREASE_TARGET' | 'TARGET_AT_TOP' | 'TOP_REACHED_ONCE' | 'HEAVIER_SUGGESTED' | 'NO_HEAVIER_AVAILABLE'
  | 'HARD_HOLD' | 'FATIGUE_HOLD' | 'SINGLE_FAIL_HOLD' | 'REPEATED_FAIL_REDUCE' | 'LIGHTER_SUGGESTED'
  | 'TECHNIQUE_HOLD' | 'TECHNIQUE_REDUCE' | 'PAIN_HOLD' | 'SKIPPED_HOLD' | 'NOT_ENOUGH_DATA'
  | 'RETURN_REDUCED' | 'RETURN_RECALIBRATE' | 'ADAPTATION' | 'PAIN_CHECK' | 'MONTHLY_DUE' | 'HEAVIER_TEST' | 'LIGHTER_TEST'
  | 'UNCALIBRATED' | 'BAND_UNAVAILABLE' | 'PAIN_PAUSED' | 'NEEDS_RECALIBRATION'
  | 'SUCCESS_WAIT' | 'SHORT_HOLD' | 'HEAVIER_WAIT' | 'HEAVIER_REJECTED_CONDITIONS' | 'TEST_CONDITIONS_NO_INCREASE'
  | 'RETURN_OK' | 'RETURN_HOLD' | 'RETURN_FAILED_REDUCE' | 'RETURN_RAMP' | 'RECALIBRATION_ADVISED' | 'RETURN_TEST'
  | 'PAIN_RESUMED' | 'EQUIPMENT_CHANGED' | 'TEST_SKIPPED'
  | 'CONTROL_CONFIRMED' | 'CONTROL_BASELINE' | 'CONTROL_DIP_HOLD' | 'CONTROL_DECLINE_EASE' | 'CONTROL_BELOW_PLAN' | 'RETURN_TEST_LOWERED'
  | 'SIDE_SKIPPED_HOLD' | 'PARTIAL_HOLD' | 'PARTIAL_WORKOUT_HOLD' | 'SHORT_EASE' | 'PAIN_CALIBRATION_BLOCKED' | 'CALIBRATION_PROVISIONAL' | 'VARIANT_HIDDEN'

export interface Reason { code: ReasonCode; text: string }

export interface Decision extends Reason {
  id: string
  at: string
  date: Day
  exerciseId: ExerciseId
  workoutId: string | null
  detail: string
}

export interface WorkoutItem {
  exerciseId: ExerciseId
  kind: 'work' | 'test'
  /** return — повторне калібрування після довгої перерви. */
  testType: 'monthly' | 'heavier' | 'lighter' | 'return' | null
  load: Load
  /** Для test — порожньо. */
  targets: number[]
  restSec: number
  /** Множник, застосований до цілей (повернення після перерви). */
  adjust: number
  adaptation: boolean
  reasons: Reason[]
  /** Лише для односторонньої вправи: з якої сторони починати. */
  firstSide?: Side
}

export type ExclusionCode = 'UNCALIBRATED' | 'BAND_UNAVAILABLE' | 'PAIN_PAUSED' | 'NEEDS_RECALIBRATION' | 'VARIANT_HIDDEN'

export interface WorkoutPlan {
  type: DayType
  mode: 'full' | 'short'
  date: Day
  warmupSec: number
  items: WorkoutItem[]
  excluded: { exerciseId: ExerciseId; code: ExclusionCode }[]
  estimatedSec: number
}

export interface SetResult {
  key: string
  exerciseId: ExerciseId
  itemIndex: number
  setIndex: number
  kind: 'work' | 'test'
  load: Load
  metric: Metric
  target: number | null
  /** Для односторонньої вправи — слабша зі сторін; 0, якщо одну пропущено. */
  value: number
  /** Лише для односторонньої вправи. */
  sides?: SideValues
  /** Фактичний відпочинок після підходу, с. */
  restSec: number | null
  completedAt: number
  source: 'manual' | 'timer' | 'confirmed'
}

export interface ExerciseFeedback {
  difficulty?: Difficulty
  technique?: Technique
  pain?: boolean
  skipped?: boolean
}

export type Phase =
  | 'warmup' | 'preparation' | 'activeSet' | 'setConfirmation'
  | 'sideSwitch' | 'rest' | 'transition' | 'paused' | 'completed' | 'interrupted'

export interface ActiveWorkout {
  id: string
  plan: WorkoutPlan
  phase: Phase
  itemIndex: number
  setIndex: number
  startedAt: number
  finishedAt: number | null
  /** Коли почалася поточна фаза (зсувається на тривалість пауз). */
  phaseAt: number
  /** Кінець таймера поточної фази; null — таймера немає / чекаємо на користувача. */
  deadline: number | null
  /** Повна тривалість поточного таймера, с (для кільця). */
  timerSec: number
  /** Під час паузи: залишок таймера та момент паузи. */
  pausedFrom: Phase | null
  pausedAt: number | null
  /** Сумарний час пауз і перерв — не входить у тривалість тренування. */
  pausedMs: number
  lastTickAt: number
  /** Підхід на час переривали (екран згасав тощо) — результат треба підтвердити. */
  unverified: boolean
  confirmValue: number | null
  /** Тривалість підготовчого відліку, с. */
  prepSec: number
  restOverrides: Partial<Record<ExerciseId, number>>
  results: SetResult[]
  /** Вже пройдені сторони поточного підходу (null у значенні — сторону пропущено). */
  sideDone?: Partial<SideValues> | null
  feedback: Partial<Record<ExerciseId, ExerciseFeedback>>
  /** Тренування завершили достроково кнопкою (не пройшовши план до кінця). */
  endedEarly: boolean
}

export type Difficulty = 'easy' | 'ok' | 'hard'

export interface HistoryEntry {
  id: string
  type: DayType | 'legacy'
  mode: 'full' | 'short'
  date: Day
  startedAt: number
  durationSec: number
  status: 'completed' | 'partial'
  plannedSets: number
  items: WorkoutItem[]
  sets: SetResult[]
  feedback: Partial<Record<ExerciseId, ExerciseFeedback>>
  wellbeing: 'good' | 'tired' | null
  /** Загальна оцінка тренування; оцінка окремої вправи має пріоритет. */
  rating: Difficulty | null
  endedEarly: boolean
  /** Стани вправ до й після — щоб перерахувати рішення після необов'язкової оцінки. */
  statesBefore: Partial<Record<ExerciseId, ExerciseState>>
  statesAfter: Partial<Record<ExerciseId, ExerciseState>>
}

export interface Measurement {
  id: string
  date: Day
  weightKg: number | null
  waistCm: number | null
  chestCm: number | null
  armCm: number | null
  hipsCm: number | null
  custom: { name: string; value: number; unit: string }[]
}

export type PhotoView = 'front' | 'side' | 'back'
export interface PhotoMeta { id: string; date: Day; view: PhotoView }

export interface Settings {
  /** 0 = неділя … 6 = субота. */
  trainingDays: number[]
  sound: boolean
  volume: number
  vibration: boolean
  wakeLock: boolean
  warmupSec: number
  prepSec: number
  restCompoundSec: number
  restIsolationSec: number
  restHoldSec: number
}

export interface LegacyData {
  profile: { name?: string; heightCm?: number; weightKg?: number } | null
  maxes: { exerciseId: string; value: number; band: string; date: Day }[]
}

export interface AppData {
  schemaVersion: 5
  revision: number
  createdAt: string
  settings: Settings
  /** Порядок масиву = відносна складність, від найлегшої. */
  bands: Band[]
  calibrations: CalibrationRecord[]
  exercises: Partial<Record<ExerciseId, ExerciseState>>
  history: HistoryEntry[]
  decisions: Decision[]
  active: ActiveWorkout | null
  measurements: Measurement[]
  photos: PhotoMeta[]
  legacy: LegacyData | null
  lastBackupAt: string | null
  /** Стандартні резинки, які вже додавались: видалені людиною не повертаються. */
  seededBands?: string[]
}
