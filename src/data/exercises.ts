export type Group = 'push' | 'pull' | 'legs' | 'core'
export type Metric = 'reps' | 'seconds'

export interface Exercise {
  id: string
  name: string
  group: Group
  muscles: string[]
  /** чи потрібна резинка (для віджимань без резинки — false) */
  band: boolean
  metric: Metric
  how: string
  video?: string // посилання на відео; поки порожньо = заглушка
}

export const GROUP_LABEL: Record<Group, string> = {
  push: 'Жим',
  pull: 'Тяга',
  legs: 'Ноги',
  core: 'Кор',
}

// Чернетка списку — буде уточнено під ваші резинки.
export const EXERCISES: Exercise[] = [
  { id: 'pushup', name: 'Віджимання', group: 'push', muscles: ['груди', 'трицепс', 'передня дельта'], band: false, metric: 'reps',
    how: 'Тіло рівною лінією, лікті ~45° від корпуса, груди майже до підлоги.' },
  { id: 'band-pushup', name: 'Віджимання з резинкою', group: 'push', muscles: ['груди', 'трицепс'], band: true, metric: 'reps',
    how: 'Резинка за спиною через лопатки, кінці в руках. Віджимайся як зазвичай — опір зростає вгорі.' },
  { id: 'band-press', name: 'Жим резинки стоячи', group: 'push', muscles: ['плечі', 'трицепс'], band: true, metric: 'reps',
    how: 'Стань на резинку, кінці біля плечей. Видихни й витисни вгору до повного випрямлення.' },
  { id: 'band-triceps', name: 'Розгинання на трицепс', group: 'push', muscles: ['трицепс'], band: true, metric: 'reps',
    how: 'Резинка закріплена зверху, лікті притиснуті до боків, розгинай руки вниз.' },

  { id: 'band-row', name: 'Тяга резинки до пояса', group: 'pull', muscles: ['широчайші', 'ромбоподібні', 'біцепс'], band: true, metric: 'reps',
    how: 'Сидячи, резинка навколо стоп. Тягни до пояса, зводь лопатки, спина пряма.' },
  { id: 'band-pulldown', name: 'Тяга зверху (лат)', group: 'pull', muscles: ['широчайші', 'біцепс'], band: true, metric: 'reps',
    how: 'Резинка зверху на дверях чи перекладині. Тягни до грудей, лікті вниз і назад.' },
  { id: 'band-pullapart', name: 'Розведення резинки (pull-apart)', group: 'pull', muscles: ['задня дельта', 'ромбоподібні'], band: true, metric: 'reps',
    how: 'Резинка перед собою на рівні грудей, розводь руки в сторони до зведення лопаток.' },
  { id: 'band-curl', name: 'Згинання на біцепс', group: 'pull', muscles: ['біцепс'], band: true, metric: 'reps',
    how: 'Стань на резинку, лікті біля корпуса, згинай руки без розгойдування.' },

  { id: 'band-squat', name: 'Присідання з резинкою', group: 'legs', muscles: ['квадріцепс', 'сідниці'], band: true, metric: 'reps',
    how: 'Резинка під стопами й на плечах. Присідай до паралелі, коліна по лінії носків.' },
  { id: 'band-deadlift', name: 'Станова тяга з резинкою', group: 'legs', muscles: ['задня поверхня стегна', 'сідниці', 'низ спини'], band: true, metric: 'reps',
    how: 'Стань на резинку, нахил із прямою спиною, випрямляйся рухом таза вперед.' },
  { id: 'band-bridge', name: 'Сідничний міст з резинкою', group: 'legs', muscles: ['сідниці', 'задня поверхня стегна'], band: true, metric: 'reps',
    how: 'Резинка над колінами, лежачи на спині підніми таз і зведи лопатки.' },

  { id: 'plank', name: 'Планка', group: 'core', muscles: ['прес', 'кор'], band: false, metric: 'seconds',
    how: 'Лікті під плечима, тіло рівною лінією, не прогинай поперек.' },
]

export const byId = (id: string) => EXERCISES.find((e) => e.id === id)!

export const BANDS = [
  { id: 'none', label: 'Без резинки' },
  { id: 'light', label: 'Легка' },
  { id: 'medium', label: 'Середня' },
  { id: 'heavy', label: 'Важка' },
  { id: 'xheavy', label: 'Дуже важка' },
] as const
export type BandId = (typeof BANDS)[number]['id']
export const bandLabel = (id: BandId) => BANDS.find((b) => b.id === id)?.label ?? id
