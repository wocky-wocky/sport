import type { DayType, Exercise, ExerciseId, MuscleId, Setup } from './types.ts'
import { CONFIG } from './config.ts'

const bandOnly = [{ id: 'band', name: 'З резинкою', usesBand: true }]
const underFeet: Setup[] = [
  { id: 'under-feet', name: 'Під обома стопами' },
  { id: 'under-one-foot', name: 'Під однією стопою' },
]
/** Одноручний жим: увімкнено на прохання користувача (є ролики). Техніку фахівець не перевіряв. Весь опір петлі — на одну руку, тому стартова резинка легша. */
const singleArmPress: Setup = {
  id: 'under-one-foot-single-arm', name: 'Під однією стопою, одна рука', unilateral: true, startBand: 'pb-13-red',
  guide: {
    cue: 'Тисни вгору, без нахилу вбік і прогину.',
    technique: [
      'Постав середину стопи на петлю з боку робочої руки: ліва стопа — ліва рука.',
      'Візьми інший кінець петлі біля плеча: долоня вперед, лікоть близько до тіла, зап’ястя пряме.',
      'Напруж прес і сідниці, стій рівно.',
      'Витисни руку вгору, не нахиляючись убік.',
      'Повільно опусти до плеча. Спершу всі повторення однією рукою, потім другою.',
    ],
    safety: [
      'Після кожної зміни сторони перевір, що стрічка повністю під серединою стопи.',
      'Не проводь натягнуту стрічку близько до обличчя.',
      'Біль у плечі, нахил убік чи прогин у попереку — зупинись або зменш навантаження.',
    ],
  },
  sideHint: {
    left: 'Стрічка під лівою стопою, кінець — у лівій руці.',
    right: 'Стрічка під правою стопою, кінець — у правій руці.',
  },
}
const { compound, isolation, hold } = CONFIG.rest

export const EXERCISES: Exercise[] = [
  {
    id: 'pushup', name: 'Віджимання', day: 'upper', loadType: 'bodyweight-or-band', metric: 'reps', complexity: 'compound',
    cue: 'Тіло однією лінією, лікті ≈45° від корпуса.',
    technique: [
      'Долоні трохи ширше плечей, пальці вперед.',
      'Напруж прес і сідниці: голова, таз і п’яти в одній лінії.',
      'Опускайся, доки груди майже торкнуться підлоги, лікті йдуть назад-вбік.',
      'Витисни себе вгору без прогину в попереку.',
    ],
    safety: ['Біль у зап’ясті чи плечі — зупинись.', 'Якщо поперек провисає — візьми легший варіант.', 'Для опори під руки бери лише стійкий предмет.'],
    primary: ['chest', 'triceps'], secondary: ['deltoids', 'abs'], equipment: 'Власна вага (варіант з резинкою — за бажанням)',
    sets: 3, range: [6, 12], startBand: 'pb-22-black', restSec: compound, secPerRep: 3.5, priority: 1,
    variants: [
      { id: 'incline', name: 'Від опори (руки вище)', usesBand: false },
      { id: 'knees', name: 'З колін', usesBand: false },
      { id: 'standard', name: 'Класичні', usesBand: false },
      { id: 'decline', name: 'Ноги на підвищенні', usesBand: false },
      { id: 'banded', name: 'З резинкою за спиною', usesBand: true },
    ],
    defaultVariant: 'standard', setups: [{ id: 'upper-back', name: 'Поперек верху спини, кінці під долонями' }], mediaId: 'pushup',
  },
  {
    id: 'band-row', name: 'Тяга резинки сидячи', day: 'upper', loadType: 'band', metric: 'reps', complexity: 'compound',
    cue: 'Тягни лікті назад, зводь лопатки.',
    technique: [
      'Сядь на підлогу, ноги вперед, коліна злегка зігнуті.',
      'Надійно заведи петлю за стопи, спина пряма.',
      'Тягни до пояса, лікті вздовж тіла, наприкінці зведи лопатки.',
      'Повертай руки повільно, не округлюючи спину.',
    ],
    safety: ['Перевір, що резинка не зісковзне зі стоп: взуття з рифленою підошвою, носки на себе.', 'Не відхиляй корпус ривком.'],
    primary: ['lats', 'rhomboids'], secondary: ['reardelts', 'biceps'], equipment: 'Замкнена резинка',
    sets: 3, range: [6, 12], startBand: 'pb-45-green', restSec: compound, secPerRep: 3.5, priority: 2,
    variants: bandOnly, defaultVariant: 'band',
    setups: [{ id: 'feet', name: 'Петля за стопами' }, { id: 'feet-wrap', name: 'За стопами з обмоткою (коротше)' }], mediaId: 'band-row',
  },
  {
    id: 'band-press', name: 'Жим над головою', day: 'upper', loadType: 'band', metric: 'reps', complexity: 'compound',
    cue: 'Тисни вгору, ребра вниз, без прогину.',
    technique: [
      'Стань на резинку, кінці біля плечей, зап’ястя над ліктями.',
      'Напруж прес і сідниці.',
      'Витисни руки вгору, голову трохи пропусти вперед під руками.',
      'Опускай до плечей під контролем.',
    ],
    safety: ['Резинка повинна бути повністю під серединою стопи.', 'Тримай натягнуту резинку подалі від обличчя.', 'Біль у плечі або прогин у попереку — зменш навантаження.'],
    primary: ['deltoids'], secondary: ['triceps', 'traps', 'abs'], equipment: 'Замкнена резинка',
    sets: 3, range: [6, 12], startBand: 'pb-22-black', restSec: compound, secPerRep: 4, priority: 3,
    variants: bandOnly, defaultVariant: 'band', setups: [...underFeet, singleArmPress], mediaId: 'band-press',
  },
  {
    id: 'band-pullapart', name: 'Розведення резинки', day: 'upper', loadType: 'band', metric: 'reps', complexity: 'isolation',
    cue: 'Руки в боки до рівня плечей, плечі вниз.',
    technique: [
      'Тримай резинку перед грудьми на витягнутих руках.',
      'Розводь руки в боки, зводячи лопатки; лікті злегка зігнуті й не рухаються.',
      'Затримайся на 2 секунди зі зведеними лопатками.',
      'Повільно поверни руки вперед. Втомлюються руки, а не спина — візьми легшу резинку.',
    ],
    safety: ['Не наближай натягнуту резинку до обличчя.', 'Перед підходом оглянь резинку на надриви.'],
    primary: ['reardelts', 'rhomboids'], secondary: ['traps'], equipment: 'Замкнена резинка',
    sets: 2, range: [10, 15], startBand: 'pb-22-black', restSec: isolation, secPerRep: 3, priority: 4,
    variants: bandOnly, defaultVariant: 'band',
    setups: [{ id: 'hands-wide', name: 'Хват ширше плечей' }, { id: 'hands-shoulder', name: 'Хват на ширині плечей' }], mediaId: 'band-pullapart',
  },
  {
    id: 'band-curl', name: 'Згинання рук на біцепс', day: 'upper', loadType: 'band', metric: 'reps', complexity: 'isolation',
    cue: 'Лікті біля корпуса, без розгойдування.',
    technique: ['Стань на резинку, долоні вперед.', 'Згинай руки, не рухаючи ліктями вперед.', 'Опускай удвічі повільніше, ніж піднімав.'],
    safety: ['Не відкидай корпус назад.', 'Резинка повинна бути надійно під стопами.'],
    primary: ['biceps'], secondary: ['forearms'], equipment: 'Замкнена резинка',
    sets: 2, range: [6, 12], startBand: 'pb-45-green', restSec: isolation, secPerRep: 3.5, priority: 5,
    variants: bandOnly, defaultVariant: 'band', setups: underFeet, mediaId: 'band-curl',
  },
  {
    id: 'band-triceps', name: 'Розгинання на трицепс над головою', day: 'upper', loadType: 'band', metric: 'reps', complexity: 'isolation',
    cue: 'Лікті вгору й поруч, рухаються лише передпліччя.',
    technique: [
      'Закріпи один край петлі під стопою, другий візьми обома руками за головою.',
      'Лікті спрямовані вгору, близько один до одного.',
      'Розігни руки вгору, затримайся на мить і повільно опусти за голову.',
    ],
    safety: ['Заводь резинку за спину обережно, тримаючи міцно: зісковзування б’є по голові чи шиї.', 'Біль у лікті або плечі — зупинись.'],
    primary: ['triceps'], secondary: ['abs'], equipment: 'Замкнена резинка',
    sets: 2, range: [6, 12], startBand: 'pb-22-black', restSec: isolation, secPerRep: 3.5, priority: 6,
    variants: bandOnly, defaultVariant: 'band',
    setups: [{ id: 'rear-foot', name: 'Під стопою задньої ноги' }, { id: 'under-one-foot', name: 'Під однією стопою, стопи поруч' }, { id: 'under-feet', name: 'Під обома стопами' }], mediaId: 'band-triceps-overhead',
  },
  {
    id: 'band-squat', name: 'Присідання', day: 'lower', loadType: 'bodyweight-or-band', metric: 'reps', complexity: 'compound',
    cue: 'Коліна за носками, спина рівна, п’яти на підлозі.',
    technique: [
      'Стопи на ширині плечей, носки трохи назовні.',
      'Опускайся, відводячи таз назад і вниз, до паралелі стегон або наскільки дозволяє техніка.',
      'Коліна рухаються по лінії носків.',
      'Вставай, відштовхуючись усією стопою.',
    ],
    safety: ['Біль у колінах — зменш глибину й навантаження або зупинись.', 'Перевір, що резинка під обома стопами.'],
    primary: ['quads', 'glutes'], secondary: ['hamstrings', 'lowerback'], equipment: 'Власна вага або замкнена резинка',
    sets: 3, range: [6, 12], startBand: 'pb-32-purple', restSec: compound, secPerRep: 4, priority: 1,
    variants: [{ id: 'bodyweight', name: 'Власна вага', usesBand: false }, { id: 'band', name: 'З резинкою', usesBand: true }],
    defaultVariant: 'band',
    setups: [{ id: 'feet-shoulders', name: 'Під стопами, кінці біля плечей' }, { id: 'feet-neck', name: 'Під стопами, петля за плечима' }], mediaId: 'band-squat',
  },
  {
    id: 'band-deadlift', name: 'Румунська тяга', day: 'lower', loadType: 'band', metric: 'reps', complexity: 'compound',
    cue: 'Таз назад, спина пряма, коліна м’які.',
    technique: [
      'Стань на резинку, руки прямі перед стегнами.',
      'Відводь таз назад, нахиляючись із прямою спиною; коліна злегка зігнуті.',
      'Зупинись, коли відчуєш розтяг задньої поверхні стегна і спина ще пряма.',
      'Повернись, подаючи таз уперед.',
    ],
    safety: ['Не округлюй спину.', 'Біль у попереку — зупинись.'],
    primary: ['hamstrings', 'glutes'], secondary: ['lowerback', 'forearms'], equipment: 'Замкнена резинка',
    sets: 3, range: [6, 12], startBand: 'pb-45-green', restSec: compound, secPerRep: 4, priority: 2,
    variants: bandOnly, defaultVariant: 'band',
    setups: [{ id: 'under-feet', name: 'Під обома стопами' }, { id: 'under-feet-wide', name: 'Стопи ширше' }], mediaId: 'band-deadlift',
  },
  {
    id: 'band-calf-raise', name: 'Підйоми на носки', day: 'lower', loadType: 'bodyweight-or-band', metric: 'reps', complexity: 'isolation',
    cue: 'Повна амплітуда, коротка пауза вгорі.',
    technique: [
      'Стань рівно, за потреби тримайся пальцями за стіну.',
      'Піднімайся на носки якнайвище.',
      'Затримайся на мить і повільно опусти п’яти.',
      'На одній нозі: виконай однакову кількість на кожну, записуй меншу.',
    ],
    safety: ['Опора для рівноваги має бути стійкою.', 'Біль в ахілловому сухожиллі — зупинись.'],
    primary: ['calves'], secondary: [], equipment: 'Власна вага або замкнена резинка',
    sets: 3, range: [10, 15], startBand: 'pb-45-green', restSec: isolation, secPerRep: 2.5, priority: 4,
    variants: [
      { id: 'bodyweight', name: 'На двох ногах', usesBand: false },
      { id: 'single', name: 'На одній нозі', usesBand: false },
      { id: 'band', name: 'З резинкою', usesBand: true },
    ],
    defaultVariant: 'bodyweight', setups: [{ id: 'feet-shoulders', name: 'Під носками, кінці біля плечей' }, { id: 'feet-hands-down', name: 'Під стопами, кінці в опущених руках' }], mediaId: 'band-calf-raise',
  },
  {
    id: 'plank', name: 'Планка', day: 'lower', loadType: 'bodyweight', metric: 'seconds', complexity: 'hold',
    cue: 'Лікті під плечима, поперек не провисає, дихай.',
    technique: [
      'Передпліччя на підлозі, лікті під плечима.',
      'Тіло рівною лінією від голови до п’ят (або колін).',
      'Напруж прес і сідниці, дихай рівно.',
      'Закінчуй, щойно не можеш утримати правильну позу.',
    ],
    safety: ['Біль у попереку чи плечах — зупинись.', 'Не затримуй дихання.'],
    primary: ['abs'], secondary: ['lowerback', 'deltoids', 'glutes'], equipment: 'Власна вага',
    sets: 3, range: [20, 60], restSec: hold, secPerRep: 1, priority: 3,
    variants: [{ id: 'knees', name: 'З колін', usesBand: false }, { id: 'standard', name: 'На передпліччях', usesBand: false }],
    defaultVariant: 'standard', setups: [], mediaId: 'plank',
  },
]

export const getExercise = (id: ExerciseId): Exercise => EXERCISES.find((e) => e.id === id)!
export const findExercise = (id: string | undefined) => EXERCISES.find((e) => e.id === id)
export const exercisesFor = (day: DayType) => EXERCISES.filter((e) => e.day === day)

export const DAY_LABEL: Record<DayType, string> = { upper: 'Верх тіла', lower: 'Низ тіла' }

export const MUSCLE_LABEL: Record<MuscleId, string> = {
  biceps: 'біцепс', triceps: 'трицепс', deltoids: 'дельти', forearms: 'передпліччя', chest: 'груди', abs: 'прес',
  lats: 'широчайші', traps: 'трапеції', rhomboids: 'ромбоподібні', reardelts: 'задня дельта', lowerback: 'низ спини',
  glutes: 'сідниці', quads: 'квадрицепс', hamstrings: 'задня поверхня стегна', calves: 'литки',
}

/** Вправи з попередньої версії, яких немає в поточній програмі (лише для показу історії). */
export const RETIRED_EXERCISES: Record<string, string> = {
  'band-pushup': 'Віджимання з резинкою', 'band-pulldown': 'Тяга зверху', 'band-bridge': 'Сідничний міст',
}
