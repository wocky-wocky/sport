import test from 'node:test'
import assert from 'node:assert/strict'
import { nextWorkout, weekView } from '../src/engine/schedule.ts'
import { addDays } from '../src/domain/dates.ts'
import { calibrateDay, session, withBands } from './fixtures.ts'

// 2026-03-02 — понеділок
const MON = '2026-03-02', TUE = addDays(MON, 1), WED = addDays(MON, 2), THU = addDays(MON, 3), FRI = addDays(MON, 4), SAT = addDays(MON, 5)
const base = () => calibrateDay(calibrateDay(withBands(), 'upper', '2026-03-01'), 'lower', '2026-03-01')

test('старт: понеділок, верх тіла', () => {
  assert.deepEqual(nextWorkout(base(), MON), { date: MON, type: 'upper', kind: 'scheduled', todayStatus: 'train' })
})

test('пропущений день переноситься, послідовність зберігається', () => {
  const d = session(base(), 'upper', MON)
  // вівторок пропущено → середа: низ
  assert.deepEqual(nextWorkout(d, WED), { date: WED, type: 'lower', kind: 'carry-over', todayStatus: 'train' })
})

test('після тренування сьогодні — нічого другого того ж дня; середа — відновлення', () => {
  let d = session(base(), 'upper', MON)
  assert.equal(nextWorkout(d, MON).todayStatus, 'done')
  assert.equal(nextWorkout(d, MON).date, TUE)
  d = session(d, 'lower', TUE)
  assert.deepEqual([nextWorkout(d, WED).todayStatus, nextWorkout(d, WED).date, nextWorkout(d, WED).type], ['rest', THU, 'upper'])
})

test('борг не накопичується після кількох тижнів пропусків', () => {
  const d = session(base(), 'upper', MON)
  const later = addDays(MON, 23) // середа через три тижні
  const n = nextWorkout(d, later)
  assert.equal(n.type, 'lower')
  const week = weekView(d, later)
  assert.equal(week.filter((w) => w.date >= later && w.status === 'planned').length <= 3, true)
})

test('не більше двох днів поспіль і чотирьох за тиждень', () => {
  let d = session(base(), 'upper', MON)
  d = session(d, 'lower', TUE)
  d = session(d, 'upper', THU)
  d = session(d, 'lower', FRI)
  assert.equal(nextWorkout(d, SAT).todayStatus, 'rest')
  assert.equal(nextWorkout(d, SAT).date, addDays(MON, 7))
  assert.deepEqual(weekView(d, SAT).map((w) => w.status), ['done', 'done', 'rest', 'done', 'done', 'rest', 'rest'])
})

test('прогноз тижня чергує верх і низ', () => {
  assert.deepEqual(weekView(base(), MON).map((w) => w.type), ['upper', 'lower', null, 'upper', 'lower', null, null])
})

test('ледь розпочате тренування не просуває послідовність', () => {
  let d = base()
  d = session(d, 'upper', MON)
  const entry = d.history[0]
  d = { ...d, history: [{ ...entry, sets: entry.sets.slice(0, 1) }] }
  assert.equal(nextWorkout(d, TUE).type, 'upper')
})
