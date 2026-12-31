import test from 'node:test'
import assert from 'node:assert/strict'
import { canUpdateNow } from '../src/app/update.ts'

test('оновлення саме стає лише на екранах, де нічого не вводять, і не під час тренування', () => {
  for (const h of ['', '#/', '#/exercises', '#/calibrate', '#/exercise/band-press']) assert.equal(canUpdateNow(h, false), true, h)
  for (const h of ['#/workout', '#/calibrate/band-press', '#/bands/new', '#/bands/pb-13-red', '#/progress?tab=body', '#/settings', '#/summary/x']) assert.equal(canUpdateNow(h, false), false, h)
  assert.equal(canUpdateNow('#/', true), false)
})
