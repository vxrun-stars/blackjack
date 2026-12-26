import { useEffect, useRef, useState } from 'preact/hooks'
import { BOSS_WINS, hasBadge, type MatchView, type Person } from '../shared/protocol'
import { buzz, DROP, hushEntrance, loadEntrance, play, playEntrance } from './sound'
import { Avatar, Button, calm } from './ui'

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

/** Des pièces d'or qui jaillissent, pour la victoire. */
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

type Vault = import('./vault').Vault
let clip: Promise<string> | null = null

/** Le film de l'entrée et le coffre en 3D, chargés dès qu'on s'assoit à un duel. */
export function loadScene() {
  if (calm()) return
  clip ??= fetch('/boss/entree-1.mp4')
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('film'))))
    .then((b) => URL.createObjectURL(b))
  clip.catch(() => (clip = null))
  void import('./vault').catch(() => {})
  void loadEntrance()?.catch(() => {})
}
const within = <T,>(p: Promise<T> | null | undefined, ms: number) =>
  Promise.race([p ?? null, new Promise<null>((r) => setTimeout(r, ms, null))]).catch(() => null)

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
  const film = useRef<HTMLVideoElement>(null)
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
    let vault: Vault | null = null
    let gone = false
    let opened = false
    const timers: number[] = []
    const later = (f: () => void, ms: number) => timers.push(window.setTimeout(f, ms))
    const over = () => gone || leaving.current
    root.current!.focus({ preventScroll: true })
    const boom = (music: boolean) => {
      opened = true
      setOpen(true)
      if (kind === 'lost') return play('lose')
      play(music ? 'coins' : 'treasure')
      buzz([90, 50, 60, 40, 120])
      if (vault) vault.open()
      else if (!soft) stop = treasure(canvas.current!, kind === 'intro' ? 0.72 : 0.45)
    }
    const intro = async () => {
      if (soft) {
        later(() => boom(false), 250)
        later(close, 5000)
        return
      }
      const v = film.current!
      loadScene()
      const [src, sound] = await Promise.all([
        within(clip, 5000),
        within(loadEntrance(), 5000),
        within(import('./vault').then((m) => m.buildVault(canvas.current!)), 5000).then((x) => {
          if (over()) x?.stop()
          else vault = x
        }),
      ])
      if (over()) return
      let filmed = false
      if (src) {
        v.src = src
        filmed = (await within(v.play().then(() => true), 3000)) ?? false
        if (over()) return
      }
      // Le film donne l'heure : le son part exactement où en est l'image, et le coffre s'ouvre sur le drop.
      const at = filmed ? v.currentTime : 0
      const drop = playEntrance(sound, at)
      const wait = drop ?? (filmed ? (DROP - at) * 1000 : 1500)
      root.current!.classList.add('charging', ...(filmed ? ['filmed'] : []))
      root.current!.style.setProperty('--wait', `${wait}ms`)
      vault?.charge(wait, filmed)
      if (drop === null) later(() => play('rumble'), wait - 1500)
      if (filmed) later(() => root.current!.classList.add('quake'), wait - 620)
      later(() => boom(drop !== null), wait)
      later(close, wait + 5600)
    }
    if (kind === 'intro') void intro()
    else later(() => boom(false), 250)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close()
    addEventListener('keydown', key)
    return () => {
      gone = true
      // Passé avant le drop, le son s'arrête ; après, la musique finit en fondu sur la partie.
      if (kind === 'intro' && !opened) hushEntrance()
      timers.forEach(clearTimeout)
      removeEventListener('keydown', key)
      stop()
      vault?.stop()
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
      <canvas ref={canvas} aria-hidden="true" />
      {kind === 'intro' && <video ref={film} muted playsInline disableRemotePlayback aria-hidden="true" />}
      {kind === 'intro' && <p class="soon">Quelqu’un approche…</p>}
      <i class="flash" aria-hidden="true" />
      <div class="words">
        {kind === 'won' && !boss ? <Medal size={132} /> : kind === 'intro' || boss === (kind === 'lost') ? <Crown size={kind === 'intro' ? 58 : 60} /> : <Avatar p={{ name: bossName, color: '#d9a514', boss: true }} size={128} />}
        <p class="top">{words.top}</p>
        <h2 class={kind === 'lost' && boss ? '' : 'gold'} style={{ '--n': longest }}>{words.big}</h2>
        <p class="sub">{words.sub}</p>
        {kind !== 'intro' && <Button class="big treasure" onClick={close}>{kind === 'won' ? 'Continuer' : 'Prendre ma revanche'}</Button>}
      </div>
      {kind === 'intro' && <p class="skip">Touche l’écran pour passer</p>}
    </div>
  )
}
