import { useEffect, useRef, useState } from 'preact/hooks'
import { BOSS_WINS, hasBadge, type MatchView, type Person } from '../shared/protocol'
import { buzz, hushEntrance, play, playEntrance } from './sound'
import { Button, calm } from './ui'

const CROWN = 'M3 7.500l4.600 3.700L12 4l4.400 7.200L21 7.500 19.300 18H4.700zM4.900 19.300h14.200v1.900H4.900z'

const Crown = ({ size = 16 }: { size?: number }) => (
  <svg class="crown" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d={CROWN} fill="currentColor" /></svg>
)

/** Le badge de ceux qui ont battu le boss. */
export const Medal = ({ size = 18 }: { size?: number }) => (
  <svg class="medal" width={size} height={size} viewBox="0 0 48 48" role="img" aria-label="A battu le boss">
    <path d="M24 1l5 4.300 6.500-1.100 2.300 6.200 6.200 2.300-1.100 6.500L47.200 24l-4.300 5 1.100 6.500-6.200 2.300-2.300 6.200-6.500-1.100L24 47.200l-5-4.300-6.500 1.100-2.300-6.200L4 35.500 5.100 29 .8 24l4.300-4.800L4 12.700l6.200-2.300 2.300-6.200L19 5.300z" fill="#f2b32c" />
    <circle cx="24" cy="24" r="15.500" fill="#7a4a05" /><circle cx="24" cy="24" r="13.700" fill="#ffd968" />
    <path d={CROWN} transform="translate(13.200 12.400) scale(.9)" fill="#7a4a05" />
  </svg>
)

/** Un pseudo : en or avec sa couronne pour le boss, suivi du badge pour ceux qui l'ont battu. */
export function Name({ p, children }: { p: Pick<Person, 'name' | 'boss' | 'badge'>; children?: string }) {
  if (!p.boss && !hasBadge(p)) return <>{children ?? p.name}</>
  return (
    <span class="named">
      <span class={p.boss ? 'gold' : ''}>{children ?? p.name}</span>
      {p.boss ? <Crown /> : <Medal />}
    </span>
  )
}

export function Score({ match, me }: { match: MatchView; me: string }) {
  const row = (id: string, label: string) => (
    <div>
      <small>{label}</small>
      {Array.from({ length: BOSS_WINS }, (_, i) => <i key={i} class={i < match.score[id]! ? 'on' : ''} />)}
    </div>
  )
  const other = me === match.boss ? match.foe : match.boss
  return (
    <div class="score" role="img" aria-label={`Toi ${match.score[me]}, en face ${match.score[other]}, premier à ${BOSS_WINS}`}>
      {row(me, 'Toi')}
      {row(other, me === match.boss ? 'Rival' : 'Boss')}
    </div>
  )
}

interface Coin { x: number; y: number; vx: number; vy: number; r: number; a: number; w: number; tilt: number }

/** Des pièces d'or qui jaillissent d'un point, tournent sur elles-mêmes et retombent. */
function treasure(canvas: HTMLCanvasElement, from: number): () => void {
  const c = canvas.getContext('2d')!
  const k = Math.min(devicePixelRatio, 2)
  const W = canvas.clientWidth
  const H = canvas.clientHeight
  canvas.width = W * k
  canvas.height = H * k
  c.scale(k, k)
  const coins: Coin[] = []
  const throwOne = (force: number) => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.5
    const v = Math.sqrt(H) * (18 + Math.random() * 26) * force
    coins.push({ x: W / 2 + (Math.random() - 0.5) * 80, y: H * from, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, r: 6 + Math.random() * 9, a: Math.random() * 6, w: 5 + Math.random() * 11, tilt: Math.random() * 3 })
  }
  for (let i = 0; i < 90; i++) throwOne(1)
  let raf = 0
  let last = performance.now()
  let left = 90
  const step = (now: number) => {
    const dt = Math.min(0.034, (now - last) / 1000)
    last = now
    // Après l'explosion, le coffre continue de déborder un instant.
    for (let i = 0; i < 2 && left > 0; i++, left--) throwOne(0.75)
    c.clearRect(0, 0, W, H)
    for (let i = coins.length - 1; i >= 0; i--) {
      const p = coins[i]!
      p.vy += 1150 * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.a += p.w * dt
      if (p.y > H + 40 && p.vy > 0) {
        coins.splice(i, 1)
        continue
      }
      const flat = Math.cos(p.a)
      c.save()
      c.translate(p.x, p.y)
      c.rotate(p.tilt)
      c.scale(Math.max(0.12, Math.abs(flat)), 1)
      c.fillStyle = '#a8690a'
      c.beginPath(); c.arc(0, 0, p.r, 0, 7); c.fill()
      c.fillStyle = Math.abs(flat) > 0.86 ? '#fff1b0' : flat > 0 ? '#ffd24a' : '#eeb02c'
      c.beginPath(); c.arc(0, 0, p.r * 0.82, 0, 7); c.fill()
      c.fillStyle = '#c98a16'
      c.beginPath(); c.moveTo(0, -p.r * 0.45); c.lineTo(p.r * 0.34, 0); c.lineTo(0, p.r * 0.45); c.lineTo(-p.r * 0.34, 0); c.fill()
      c.restore()
    }
    if (coins.length || left) raf = requestAnimationFrame(step)
  }
  raf = requestAnimationFrame(step)
  return () => cancelAnimationFrame(raf)
}

const Chest = () => (
  <svg class="chest" viewBox="0 0 200 150" aria-hidden="true">
    <g>
    <g class="heap">
      <path d="M24 28h152v52H24z" fill="#2a1503" />
      <path d="M30 80c4-20 18-22 26-30 10-10 20-4 30-14 10-9 22-6 30 3 9 9 20 4 30 14 8 8 20 10 24 27z" fill="#f2b32c" />
      {[[48, 66], [66, 56], [88, 48], [110, 46], [132, 56], [152, 68], [78, 68], [122, 68], [100, 60]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="9.500" fill="#ffd968" stroke="#b9780f" stroke-width="2" />)}
    </g>
    <g class="lid">
      <path d="M18 70V52C18 27 40 12 66 12h68c26 0 48 15 48 40v18z" fill="#7d420f" />
      <path d="M18 60h164v11H18zM44 17l15-5v58H44zM141 12l15 5v53h-15z" fill="#f0b42e" />
    </g>
    <path d="M18 76h164v58a8 8 0 01-8 8H26a8 8 0 01-8-8z" fill="#64330a" />
    <path d="M18 76h164v9H18zM18 129h164v5a8 8 0 01-8 8H26a8 8 0 01-8-8zM44 76h15v66H44zM141 76h15v66h-15z" fill="#e2a021" />
    <path d="M84 70h32v26a8 8 0 01-8 8H92a8 8 0 01-8-8z" fill="#ffd968" />
    <path d="M100 79a5 5 0 012.600 9.200l1.600 8h-8.400l1.600-8A5 5 0 01100 79z" fill="#5b3204" />
    </g>
  </svg>
)

/** Le coffre se débat, de plus en plus vite et de plus en plus fort, jusqu'à l'ouverture. */
function tremble(el: Element, total: number): Animation {
  const frames: Keyframe[] = [{ offset: 0, transform: 'none' }]
  for (let t = Math.min(700, total * 0.2); t < total - 120; ) {
    const p = t / total
    const k = 0.35 + p * 0.95
    const hit = (ms: number, transform: string) => frames.push({ offset: (t + ms) / total, transform })
    hit(0, 'none')
    hit(35, `translate(${-4 * k}px, ${-8 * k}px) rotate(${-5 * k}deg)`)
    hit(75, `translate(${4 * k}px, ${-3 * k}px) rotate(${5 * k}deg)`)
    hit(110, 'none')
    t += 115 + (1 - p) ** 1.6 * total * 0.15
  }
  frames.push({ offset: 1, transform: 'none' })
  return el.animate(frames, total)
}

export interface BossScene {
  kind: 'intro' | 'won' | 'lost'
  /** Je suis le boss. */
  boss: boolean
  bossName: string
  foeName: string
  score: string
}

/** Le grand moment, plein écran : l'entrée du boss, puis la fin du match. */
export function BossEvent({ scene, onDone }: { scene: BossScene; onDone: () => void }) {
  const { kind, boss, bossName, foeName, score } = scene
  const canvas = useRef<HTMLCanvasElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [out, setOut] = useState(false)
  const leaving = useRef(false)
  const close = () => {
    if (leaving.current) return
    leaving.current = true
    setOut(true)
    setTimeout(onDone, 380)
  }
  useEffect(() => {
    const soft = calm()
    let stop = () => {}
    let gone = false
    let opened = false
    let timers: number[] = []
    root.current!.focus({ preventScroll: true })
    /** Tout s'ouvre dans `wait` ms ; avec la musique, c'est l'instant du drop. */
    const start = (wait: number, music: boolean) => {
      if (kind === 'intro' && !soft) {
        root.current!.style.setProperty('--wait', `${wait}ms`)
        root.current!.classList.add('charging')
        tremble(root.current!.querySelector('.chest > g')!, wait)
        if (!music) play('rumble')
      }
      timers = [
        window.setTimeout(() => {
          opened = true
          setOpen(true)
          if (kind === 'lost') return play('lose')
          play(music ? 'coins' : 'treasure')
          buzz([90, 50, 60, 40, 120])
          if (!soft) stop = treasure(canvas.current!, kind === 'intro' ? 0.72 : 0.45)
        }, wait),
        ...(kind === 'intro' ? [window.setTimeout(close, wait + 4900)] : []),
      ]
    }
    if (kind === 'intro')
      void playEntrance(() => !gone && !leaving.current).then((drop) => {
        if (!gone && !leaving.current) start(drop ?? (soft ? 250 : 1500), drop !== null)
      })
    else start(250, false)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close()
    addEventListener('keydown', key)
    return () => {
      gone = true
      // Passé avant le drop, le son s'arrête ; après, la musique finit en fondu sur la partie.
      if (kind === 'intro' && !opened) hushEntrance()
      timers.forEach(clearTimeout)
      removeEventListener('keydown', key)
      stop()
    }
  }, [])

  const words =
    kind === 'intro'
      ? { top: boss ? `${foeName} te défie` : 'Tu affrontes le boss', big: bossName, sub: boss ? `Premier à ${BOSS_WINS} victoires. Défends ton trésor.` : `Premier à ${BOSS_WINS} victoires. Bats-le et porte son badge pendant 72 h.` }
      : kind === 'won'
        ? { top: `Victoire ${score}`, big: boss ? 'Trésor gardé' : 'Boss battu !', sub: boss ? `${foeName} repart sans le badge.` : 'Ton badge brille pendant 72 h, à côté de ton pseudo.' }
        : { top: `Défaite ${score}`, big: boss ? foeName : bossName, sub: boss ? 'a pris ton trésor. Le badge lui revient pour 72 h.' : 'garde son trésor. La revanche est ouverte.' }
  const longest = Math.max(...words.big.split(' ').map((w) => w.length), 6)
  return (
    <div class={`boss-event is-${kind} ${open ? 'open' : ''} ${out ? 'out' : ''}`} ref={root} role="dialog" aria-modal="true" aria-label={`${words.top}, ${words.big}`} tabIndex={-1}
      onClick={kind === 'intro' ? close : undefined}>
      {kind !== 'lost' && <div class="rays" aria-hidden="true" />}
      {kind === 'intro' && <i class="glow" aria-hidden="true" />}
      {kind === 'intro' && <Chest />}
      <canvas ref={canvas} aria-hidden="true" />
      <i class="flash" aria-hidden="true" />
      <div class="words">
        {kind === 'won' && !boss ? <Medal size={132} /> : <Crown size={kind === 'intro' ? 76 : 60} />}
        <p class="top">{words.top}</p>
        <h2 class={kind === 'lost' && boss ? '' : 'gold'} style={{ '--n': longest }}>{words.big}</h2>
        <p class="sub">{words.sub}</p>
        {kind !== 'intro' && <Button class="big treasure" onClick={close}>{kind === 'won' ? 'Continuer' : 'Prendre ma revanche'}</Button>}
      </div>
      {kind === 'intro' && <p class="skip">Touche l’écran pour passer</p>}
    </div>
  )
}
