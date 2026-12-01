/**
 * Усі пороги тренувального алгоритму. Це конфігуровані стартові значення,
 * а не фізіологічні закони.
 */
export const CONFIG = {
  calibration: {
    /** Частка максимуму для робочої цілі. Для субмаксимального тесту (зупинка із запасом) — вища. */
    maxFraction: 0.7,
    submaxFraction: 0.8,
    holdFraction: 0.6,
    /** Зменшення цілі з кожним наступним підходом (накопичення втоми). */
    fatigueDropPerSet: 1,
    secondsRound: 5,
    minReps: 3,
    minSeconds: 10,
    degradedTechniqueFactor: 0.9,
    /** Різниця між сторонами понад це значення показується як інформація (припущення, не діагноз). */
    sideGapNotice: 2,
  },
  progression: {
    repIncrement: 1,
    secondsIncrement: 5,
    topStreakForHeavier: 2,
    failStreakForReduce: 2,
    restBonusStepSec: 15,
    restBonusMaxSec: 60,
    /** Скільки успішних повних тренувань потрібно, щоб підняти ціль без відгуку про складність. */
    successesWithoutFeedback: 2,
    /** …і коли людина сама позначила «легко» чи «нормально». */
    successesWithFeedback: 1,
    /** Пауза перед повторним тестом важчого навантаження після невдалої спроби. */
    heavierRetryDays: 14,
  },
  /** Тимчасове полегшення першого тренування після болю (постійні цілі не змінюються). */
  pain: { returnFactor: 0.8 },
  /** Перші тижні: менший обсяг, перехід на повний — за результатами. */
  /** Контрольний тест порівнюється з попереднім придатним максимумом того самого навантаження. */
  control: { significantFraction: 0.15, significantMinReps: 2, significantMinSeconds: 10 },
  adaptation: { sets: 2, minDays: 7, minSuccesses: 3, maxDays: 14 },
  breaks: { easeAfterDays: 14, easeFactor: 0.85, recalibrateAfterDays: 28, recalibrateFactor: 0.7 },
  monthly: { intervalDays: 30, maxPerWorkout: 1, postponeDays: 3, maxIncreaseReps: 3, maxIncreaseSeconds: 15 },
  schedule: { trainingDays: [1, 2, 4, 5], maxConsecutiveDays: 2, maxPerWeek: 4, carryOverDays: 3 },
  timing: {
    warmupSec: 300,
    shortWarmupSec: 180,
    prepSec: 10,
    /** Час на зміну сторони в односторонній вправі (припущення). Не відпочинок. */
    sideSwitchSec: 12,
    setupSec: 30,
    transitionMinSec: 45,
    shortMaxSec: 20 * 60,
    shortSets: 2,
    /** Пауза між тіками, після якої вважаємо, що застосунок був у фоні. */
    staleTickMs: 2500,
    /** Стрибок системного годинника, який компенсуємо. */
    clockJumpMs: 2000,
    longGapMs: 30 * 60 * 1000,
    interruptedStaleHours: 6,
  },
  rest: { compound: 120, isolation: 75, hold: 60 },
  reminders: { measurementDays: 14, photoDays: 30, backupWorkouts: 8, backupDays: 30 },
} as const
