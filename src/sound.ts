import { state } from './store'

/** Sons fabriqués à la volée : aucun fichier à charger, aucun retard. */
let ctx: AudioContext | null = null
let noise: AudioBuffer | null = null

/** iOS n'autorise le son qu'après un premier geste. */
export function unlockSound() {
  const wake = () => {
    ctx ??= new AudioContext()
    if (ctx.state !== 'running') void ctx.resume()
  }
  addEventListener('pointerup', wake, { passive: true })
  addEventListener('keydown', wake)
}

function hiss(at: number, dur: number, freq: number, q: number, vol: number, slide = freq) {
  const c = ctx!
  if (!noise) {
    noise = c.createBuffer(1, c.sampleRate / 2, c.sampleRate)
    const d = noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  }
  const src = c.createBufferSource()
  src.buffer = noise
  const f = c.createBiquadFilter()
  f.type = 'bandpass'
  f.Q.value = q
  f.frequency.setValueAtTime(freq, at)
  f.frequency.exponentialRampToValueAtTime(slide, at + dur)
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, at)
  g.gain.exponentialRampToValueAtTime(vol, at + dur * 0.15)
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  src.connect(f).connect(g).connect(c.destination)
  src.start(at, Math.random() * 0.2, dur + 0.02)
}

function tone(at: number, dur: number, freq: number, vol: number, type: OscillatorType = 'sine') {
  const c = ctx!
  const o = c.createOscillator()
  o.type = type
  o.frequency.value = freq
  const g = c.createGain()
  g.gain.setValueAtTime(vol, at)
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  o.connect(g).connect(c.destination)
  o.start(at)
  o.stop(at + dur)
}

type Sound = 'card' | 'flip' | 'chip' | 'chips' | 'win' | 'blackjack' | 'turn' | 'message' | 'notify'

export function play(s: Sound) {
  if (!state.prefs.sound || !ctx || ctx.state !== 'running' || document.hidden) return
  const t = ctx.currentTime
  const clack = (at: number, v = 1) => {
    const p = 0.96 + Math.random() * 0.08
    tone(at, 0.05, 3100 * p, 0.05 * v, 'triangle')
    tone(at, 0.035, 5200 * p, 0.03 * v)
    hiss(at, 0.03, 4200, 2, 0.09 * v)
  }
  switch (s) {
    case 'card':
      hiss(t, 0.13, 2600, 0.8, 0.13, 900)
      hiss(t + 0.11, 0.05, 700, 1.2, 0.16)
      break
    case 'flip':
      hiss(t, 0.07, 3400, 1, 0.12, 1600)
      hiss(t + 0.09, 0.05, 900, 1.2, 0.15)
      break
    case 'chip':
      clack(t)
      break
    case 'chips':
      for (let i = 0; i < 5; i++) clack(t + i * 0.055, 0.8)
      break
    case 'win':
      for (let i = 0; i < 4; i++) clack(t + i * 0.06, 0.8)
      tone(t, 0.5, 659, 0.045)
      tone(t + 0.1, 0.6, 988, 0.045)
      break
    case 'blackjack':
      ;[523, 659, 784, 1047].forEach((f, i) => tone(t + i * 0.09, 0.7, f, 0.05))
      break
    case 'turn':
      tone(t, 0.25, 880, 0.05)
      break
    case 'message':
      tone(t, 0.12, 1180, 0.035)
      break
    case 'notify':
      tone(t, 0.2, 784, 0.05)
      tone(t + 0.12, 0.3, 1047, 0.05)
  }
}

/** Petite vibration, sur les téléphones qui le permettent. */
export const buzz = (ms: number | number[]) => {
  if (state.prefs.sound) navigator.vibrate?.(ms)
}
