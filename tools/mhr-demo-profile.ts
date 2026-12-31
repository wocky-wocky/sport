/**
 * Демо-профіль для тестової збірки MHR: усі 10 вправ відкалібровані саме тими способами, для яких є ролики F.4,
 * і чотири стандартні резинки. Усі дані вигадані. Запуск: `node tools/mhr-demo-profile.ts <файл.json>`.
 * Імпортується в тестовій збірці кнопкою «Тест MHR» у Налаштуваннях (звичайний шлях імпорту, з підтвердженням).
 */
import { writeFileSync } from 'node:fs'
import type { AppData, DayType, HistoryEntry, Load } from '../src/domain/types.ts'
import { emptyData } from '../src/storage/schema.ts'
import { MemoryBackend } from '../src/storage/backend.ts'
import { buildBackup, parseBackup } from '../src/storage/backup.ts'
import { addDays, toDay } from '../src/domain/dates.ts'
import { PREVIEW } from '../src/domain/availability.ts'
import { DEFAULT_BANDS } from '../src/domain/defaultBands.ts'
import { applyCalibration } from '../src/engine/calibration.ts'
import { calibrate, record } from '../tests/fixtures.ts'

PREVIEW.unapproved = true // одноручний жим
const today = toDay(), start = addDays(today, -5)
const L = (bandId: string, setupId: string): Load => ({ variantId: 'band', bandId, setupId })
const bw = (variantId: string): Load => ({ variantId, bandId: null, setupId: 'none' })
let d: AppData = { ...emptyData(new Date(`${start}T10:00:00`)), bands: structuredClone([...DEFAULT_BANDS]), seededBands: DEFAULT_BANDS.map((b) => b.id) }
const PLAN: [string, number, Load][] = [
  ['pushup', 14, bw('standard')], ['band-row', 16, L('pb-22-black', 'feet-wrap')], ['band-pullapart', 20, L('pb-13-red', 'hands-wide')],
  ['band-curl', 15, L('pb-13-red', 'under-feet')], ['band-triceps', 15, L('pb-13-red', 'under-one-foot')], ['band-squat', 17, bw('bodyweight')],
  ['band-deadlift', 17, L('pb-32-purple', 'under-feet')], ['band-calf-raise', 25, L('pb-13-red', 'feet-hands-down')], ['plank', 50, bw('standard')],
]
for (const [id, reps, load] of PLAN) d = calibrate(d, id as never, reps, start, { load })
d = applyCalibration(d, { ...record(d, 'band-press', 12, start, { load: L('pb-13-red', 'under-one-foot-single-arm') }), sides: { left: 12, right: 12 } })
/** Позначка вже виконаного дня: наступним програма запропонує протилежний. */
const marker = (type: DayType, date: string): HistoryEntry => ({ id: `demo-${type}-${date}`, type, mode: 'full', date, startedAt: Date.parse(`${date}T10:00:00`), durationSec: 2100, status: 'completed', plannedSets: 0, items: [], sets: [], feedback: {}, wellbeing: null, rating: null, endedEarly: false, statesBefore: {}, statesAfter: {} })
const out = async (data: AppData, file: string) => {
  const text = JSON.stringify(await buildBackup(data, new MemoryBackend(), false))
  const parsed = parseBackup(text)
  if (!parsed.ok) throw new Error(parsed.error)
  writeFileSync(file, text)
  console.log(`${file}: калібрувань ${parsed.summary.calibrations}, резинок ${parsed.summary.bands}`)
}
await out(d, process.argv[2]) // далі — верхній день (віджимання, тяга, жим, розведення, біцепс, трицепс)
await out({ ...d, history: [marker('upper', addDays(today, -1))] }, process.argv[3] ?? process.argv[2].replace('.json', '-lower.json')) // далі — нижній (присідання, румунська тяга, підйом на носки, планка)
