import { state } from './store'

/** Cartes et jetons enregistrés pour de vrai (pack « Casino Audio » de Kenney, domaine public). */
const TAKES = {
  card: ['carte-1', 'carte-2', 'carte-3', 'carte-4'],
  flip: ['retourne-1', 'retourne-2'],
  chip: ['jeton-1', 'jeton-2', 'jeton-3'],
  gain: ['gain-1', 'gain-2'],
  lose: ['perte-1', 'perte-2'],
  shuffle: ['melange'],
  sweep: ['ramasse'],
  tap: ['clic'],
} satisfies Record<string, string[]>
type Take = keyof typeof TAKES
const LEVEL: Record<Take, number> = { card: 0.7, flip: 0.75, chip: 0.8, gain: 0.9, lose: 0.5, shuffle: 0.55, sweep: 0.5, tap: 0.3 }

let ctx: AudioContext | null = null
let out: AudioNode | null = null
const buffers = new Map<string, AudioBuffer>()
const lastTake = new Map<Take, string>()

/** iOS n'autorise le son qu'après un premier geste ; on en profite pour charger les enregistrements. */
export function unlockSound() {
  const wake = () => {
    if (!ctx) {
      ctx = new AudioContext()
      // Un léger compresseur : plusieurs jetons d'un coup ne saturent pas.
      const comp = ctx.createDynamicsCompressor()
      comp.threshold.value = -14
      comp.connect(ctx.destination)
      out = comp
      for (const name of Object.values(TAKES).flat())
        fetch(`/sounds/${name}.mp3`)
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(name))))
          .then((b) => ctx!.decodeAudioData(b))
          .then((b) => buffers.set(name, b))
          .catch(() => {})
    }
    if (ctx.state !== 'running') void ctx.resume()
  }
  addEventListener('pointerup', wake, { passive: true })
  addEventListener('keydown', wake)
}

/** Jamais deux fois de suite la même prise, et une hauteur qui varie un peu : l'oreille n'entend pas la répétition. */
function take(kind: Take, at = 0, dur?: number) {
  const names = TAKES[kind].filter((n) => buffers.has(n) && (TAKES[kind].length === 1 || n !== lastTake.get(kind)))
  const name = names[Math.floor(Math.random() * names.length)]
  if (!name) return
  lastTake.set(kind, name)
  const c = ctx!
  const src = c.createBufferSource()
  src.buffer = buffers.get(name)!
  src.playbackRate.value = 0.95 + Math.random() * 0.1
  const g = c.createGain()
  const t = c.currentTime + at
  const v = LEVEL[kind] * (0.88 + Math.random() * 0.12)
  g.gain.setValueAtTime(v, t)
  if (dur) {
    g.gain.setValueAtTime(v, t + dur - 0.2)
    g.gain.linearRampToValueAtTime(0, t + dur)
  }
  src.connect(g).connect(out!)
  src.start(t, 0, dur)
}

function tone(at: number, dur: number, freq: number, vol: number) {
  const c = ctx!
  const t = c.currentTime + at
  // Une fondamentale et une octave très douce : plus proche d'une cloche que d'un bip.
  for (const [f, v] of [[freq, vol], [freq * 2, vol * 0.25]] as const) {
    const o = c.createOscillator()
    o.frequency.value = f
    const g = c.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(v, t + 0.012)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(g).connect(out!)
    o.start(t)
    o.stop(t + dur)
  }
}

type Sound = Take | 'win' | 'blackjack' | 'turn' | 'message' | 'notify' | 'rumble' | 'treasure' | 'coins'

/** Un coup sourd, dont la note tombe comme une grosse caisse. */
function thud(at: number, dur: number, vol: number) {
  const t = ctx!.currentTime + at
  const o = ctx!.createOscillator()
  const g = ctx!.createGain()
  o.frequency.setValueAtTime(130, t)
  o.frequency.exponentialRampToValueAtTime(38, t + dur * 0.6)
  g.gain.setValueAtTime(vol, t)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(out!)
  o.start(t)
  o.stop(t + dur)
}

/** Un accord de cuivres : des dents de scie dont le filtre s'ouvre. */
function brass(at: number, dur: number, notes: number[]) {
  const t = ctx!.currentTime + at
  const f = ctx!.createBiquadFilter()
  const g = ctx!.createGain()
  f.frequency.setValueAtTime(300, t)
  f.frequency.exponentialRampToValueAtTime(2600, t + 0.12)
  f.frequency.exponentialRampToValueAtTime(700, t + dur)
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(0.06, t + 0.04)
  g.gain.setValueAtTime(0.06, t + dur * 0.6)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  f.connect(g).connect(out!)
  for (const n of notes)
    for (const detune of [-7, 7]) {
      const o = ctx!.createOscillator()
      o.type = 'sawtooth'
      o.frequency.value = n
      o.detune.value = detune
      o.connect(f)
      o.start(t)
      o.stop(t + dur)
    }
}

export function play(s: Sound) {
  if (!state.prefs.sound || !ctx || ctx.state !== 'running' || document.hidden) return
  switch (s) {
    case 'win':
      take('gain', 0.1)
      take('chip', 0.32)
      tone(0, 0.5, 659, 0.07)
      return tone(0.1, 0.7, 988, 0.07)
    case 'blackjack':
      take('gain', 0.25)
      take('gain', 0.5)
      return [523, 659, 784, 1047, 1319].forEach((f, i) => tone(i * 0.08, 0.9, f, 0.07))
    case 'turn':
      return tone(0, 0.3, 880, 0.06)
    case 'message':
      return tone(0, 0.14, 1180, 0.05)
    case 'notify':
      tone(0, 0.22, 784, 0.07)
      return tone(0.12, 0.35, 1047, 0.07)
    case 'rumble':
      // Le coffre se débat de plus en plus vite.
      return [0, 0.42, 0.78, 1.04, 1.22, 1.36].forEach((t, i) => {
        thud(t, 0.4, 0.35 + i * 0.07)
        take('chip', t)
      })
    case 'coins':
      for (let i = 0; i < 9; i++) take(i % 3 ? 'chip' : 'gain', 0.1 + i * 0.16)
      return
    case 'treasure':
      thud(0, 1.1, 0.9)
      brass(0.05, 0.28, [262, 330, 392])
      brass(0.36, 0.2, [262, 330, 392])
      brass(0.58, 1.7, [349, 440, 523, 698])
      for (let i = 0; i < 9; i++) take(i % 3 ? 'chip' : 'gain', 0.1 + i * 0.16)
      return [1047, 1319, 1568, 2093].forEach((f, i) => tone(0.75 + i * 0.09, 1.1, f, 0.045))
    case 'shuffle':
      return take('shuffle', 0, 1.4)
    default:
      take(s)
  }
}

/** L'entrée du boss : la voix, puis le drop de la musique à cet instant précis du fichier. */
const DROP = 6.1
let entrance: Promise<AudioBuffer> | null = null
let stopEntrance: (() => void) | null = null

/** Chargée en s'asseyant à une table, pour être prête quand le boss arrive. */
export function loadEntrance() {
  if (!ctx || entrance) return entrance
  entrance = fetch('/sounds/boss.mp3')
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('boss'))))
    .then((b) => ctx!.decodeAudioData(b))
  entrance.catch(() => (entrance = null))
  return entrance
}

/** Lance l'entrée et rend le nombre de millisecondes avant le drop, ou null si le son ne peut pas partir. */
export async function playEntrance(wanted: () => boolean): Promise<number | null> {
  const audible = () => state.prefs.sound && ctx?.state === 'running' && !document.hidden
  if (!audible()) return null
  const late = new Promise<null>((r) => setTimeout(r, 3000, null))
  const buffer = await Promise.race([loadEntrance(), late]).catch(() => null)
  if (!buffer || !audible() || !wanted()) return null
  const c = ctx!
  const src = c.createBufferSource()
  const g = c.createGain()
  src.buffer = buffer
  g.gain.value = 0.9
  // Sans passer par le compresseur, qui écraserait le drop.
  src.connect(g).connect(c.destination)
  const t = c.currentTime + 0.05
  src.start(t)
  stopEntrance = () => {
    g.gain.setTargetAtTime(0, c.currentTime, 0.12)
    src.stop(c.currentTime + 0.8)
    stopEntrance = null
  }
  src.onended = () => (stopEntrance = null)
  return (0.05 + DROP + (c.outputLatency || 0)) * 1000
}
export const hushEntrance = () => stopEntrance?.()

/** Petite vibration, sur les téléphones qui le permettent. */
export const buzz = (ms: number | number[]) => {
  if (state.prefs.sound) navigator.vibrate?.(ms)
}
