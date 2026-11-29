/**
 * Локальні сигнали на Web Audio — без файлів і мережі. AudioContext створюється лише
 * з жесту користувача (вимоги iOS Safari та autoplay).
 */
import type { Cue } from '../workout/cues.ts'

type Note = [freq: number, at: number, dur: number]

const SOUNDS: Record<Cue, Note[]> = {
  start: [[523, 0, .12], [784, .13, .2]],
  warmupDone: [[660, 0, .12], [660, .18, .12]],
  tick: [[880, 0, .07]],
  holdStart: [[1047, 0, .25]],
  timedDone: [[988, 0, .1], [1319, .11, .28]],
  restDone: [[784, 0, .35]],
  nextExercise: [[587, 0, .1], [740, .11, .1], [880, .22, .16]],
  workoutDone: [[523, 0, .14], [659, .15, .14], [784, .3, .14], [1047, .45, .4]],
}
const BUZZ: Partial<Record<Cue, number[]>> = {
  start: [60], warmupDone: [80, 60, 80], holdStart: [60], timedDone: [200], restDone: [150], nextExercise: [60, 50, 60], workoutDone: [100, 80, 100, 80, 250],
}

let ctx: AudioContext | null = null

export function unlockAudio() {
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return
  try {
    if (!ctx || ctx.state === 'closed') {
      ctx = new Ctor()
      // старі iOS «прокидаються» лише після відтворення чогось у жесті
      const silent = ctx.createBufferSource()
      silent.buffer = ctx.createBuffer(1, 1, 22050)
      silent.connect(ctx.destination)
      silent.start(0)
    }
    // після дзвінка чи фону iOS переводить контекст у suspended/interrupted
    if (ctx.state !== 'running') void ctx.resume().catch(() => {})
  } catch { ctx = null }
}

/** Повернення з фону: пробуємо відновити вже розблокований контекст (без жесту може не вдатися). */
export function resumeAudio() { if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => {}) }
/** true — звук зараз прозвучить; false — потрібен дотик або API немає. */
export const audioReady = () => !!ctx && ctx.state === 'running'

export interface SoundSettings { sound: boolean; volume: number; vibration: boolean }

export function playCue(cue: Cue, s: SoundSettings) {
  if (s.vibration && BUZZ[cue]) navigator.vibrate?.(BUZZ[cue]!)
  // призупинений контекст не накопичує сигнали «на потім»
  if (!s.sound || s.volume <= 0 || !ctx || ctx.state !== 'running') return
  const t0 = ctx.currentTime + 0.01
  for (const [freq, at, dur] of SOUNDS[cue]) {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0.0001, t0 + at)
    gain.gain.exponentialRampToValueAtTime(0.5 * Math.min(1, s.volume), t0 + at + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur)
    osc.connect(gain).connect(ctx.destination)
    osc.start(t0 + at)
    osc.stop(t0 + at + dur + 0.02)
  }
}

export const audioSupported = () => typeof window !== 'undefined' && ('AudioContext' in window || 'webkitAudioContext' in window)
export const vibrationSupported = () => typeof navigator !== 'undefined' && 'vibrate' in navigator
