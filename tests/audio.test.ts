/** Web Audio з підставним контекстом: розблокування жестом, гучність, фон, відсутність API. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { audioReady, playCue, resumeAudio, unlockAudio } from '../src/services/audio.ts'

const log = { created: 0, resumed: 0, osc: 0, peaks: [] as number[], buzz: [] as unknown[] }
class Ctx {
  state = 'suspended'
  currentTime = 0
  destination = {}
  constructor() { log.created++ }
  async resume() { log.resumed++; this.state = 'running' }
  createBuffer() { return {} }
  createBufferSource() { return { connect() {}, start() {}, buffer: null } }
  createOscillator() { log.osc++; return { type: '', frequency: { value: 0 }, connect: (g: unknown) => g, start() {}, stop() {} } }
  createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime: (v: number) => { if (v > 0.001) log.peaks.push(v) } }, connect() {} } }
}
const g = globalThis as unknown as { window?: unknown; navigator: { vibrate?: unknown } }
const on = { sound: true, volume: 1, vibration: true }

test('без Web Audio і вібрації нічого не ламається', () => {
  g.window = {}
  unlockAudio(); resumeAudio(); playCue('restDone', on)
  assert.equal(audioReady(), false)
})

test('контекст лише після жесту; гучність і вимкнення працюють; у фоні сигнали не накопичуються', async () => {
  g.window = { AudioContext: Ctx }
  Object.defineProperty(globalThis.navigator, 'vibrate', { configurable: true, value: (p: unknown) => { log.buzz.push(p) } })
  playCue('restDone', on)
  assert.deepEqual([log.created, log.osc], [0, 0])
  unlockAudio(); await Promise.resolve()
  assert.equal(audioReady(), true)
  playCue('restDone', on); playCue('restDone', { ...on, volume: 0.4 })
  assert.deepEqual([log.osc, log.peaks], [2, [0.5, 0.2]])
  playCue('workoutDone', { ...on, sound: false }); playCue('restDone', { ...on, volume: 0 })
  assert.equal(log.osc, 2)
  assert.ok(log.buzz.length > 0)
  const n = log.buzz.length; playCue('restDone', { ...on, vibration: false }); assert.equal(log.buzz.length, n)
  unlockAudio()
  assert.equal(log.created, 1)
})
