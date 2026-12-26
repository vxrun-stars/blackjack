import { useLayoutEffect, useRef } from 'preact/hooks'
import type { Rank, Suit } from '../shared/engine'
import { CHIPS, type CardView } from '../shared/protocol'
import { play } from './sound'
import { calm, LOGO_PATH } from './ui'

const SUIT: Record<Suit, string> = {
  h: 'M50 90C30 73 8 56 8 33 8 19 19 9 31 9c8 0 15 5 19 12C54 14 61 9 69 9c12 0 23 10 23 24 0 23-22 40-42 57z',
  d: 'M50 6L84 50 50 94 16 50z',
  s: 'M50 6c18 20 42 33 42 53 0 12-9 20-20 20-7 0-13-3-17-9 1 10 4 17 11 24H34c7-7 10-14 11-24-4 6-10 9-17 9C17 79 8 71 8 59 8 39 32 26 50 6z',
  c: 'M50 7c12 0 21 9 21 20 0 7-3 12-8 16 3-1 6-2 9-2 12 0 21 9 21 20s-9 20-21 20c-7 0-13-4-17-10 1 9 4 16 11 23H34c7-7 10-14 11-23-4 6-10 10-17 10C16 81 7 72 7 61s9-20 21-20c3 0 6 1 9 2-5-4-8-9-8-16C29 16 38 7 50 7z',
}
const NAMES: Record<Rank, string> = {
  A: 'as', '2': '2', '3': '3', '4': '4', '5': '5', '6': '6', '7': '7', '8': '8', '9': '9', T: '10', J: 'valet', Q: 'dame', K: 'roi',
}
const SUIT_NAMES: Record<Suit, string> = { s: 'pique', h: 'cœur', d: 'carreau', c: 'trèfle' }

// Disposition traditionnelle des points : colonnes G/C/D, hauteur de 0 à 1.
const L = 87, C = 120, R = 153
const pair = (y: number): [number, number][] => [[L, y], [R, y]]
const PIPS: Partial<Record<Rank, [number, number][]>> = {
  '2': [[C, 0], [C, 1]],
  '3': [[C, 0], [C, 0.5], [C, 1]],
  '4': [...pair(0), ...pair(1)],
  '5': [...pair(0), [C, 0.5], ...pair(1)],
  '6': [...pair(0), ...pair(0.5), ...pair(1)],
  '7': [...pair(0), [C, 0.25], ...pair(0.5), ...pair(1)],
  '8': [...pair(0), [C, 0.25], ...pair(0.5), [C, 0.75], ...pair(1)],
  '9': [...pair(0), ...pair(0.333), [C, 0.5], ...pair(0.667), ...pair(1)],
  T: [...pair(0), [C, 0.167], ...pair(0.333), ...pair(0.667), [C, 0.833], ...pair(1)],
}

const Mark = ({ s, x, y, size, down }: { s: Suit; x: number; y: number; size: number; down?: boolean }) => (
  <path d={SUIT[s]} transform={`translate(${x} ${y}) scale(${size / 100}) ${down ? 'rotate(180)' : ''} translate(-50 -50)`} />
)

function Index({ r, s }: { r: Rank; s: Suit }) {
  return (
    <>
      <text x="37" y="66" text-anchor="middle" font-size="68" font-weight="700" letter-spacing={r === 'T' ? -9 : 0}
        {...(r === 'T' ? { textLength: 58, lengthAdjust: 'spacingAndGlyphs' } : {})}>
        {r === 'T' ? '10' : r}
      </text>
      <Mark s={s} x={37} y={97} size={42} />
    </>
  )
}

export function Face({ r, s }: { r: Rank; s: Suit }) {
  const court = 'JQK'.includes(r)
  return (
    <svg class="face" viewBox="0 0 240 360" fill={s === 'h' || s === 'd' ? '#d3222f' : '#15181a'} aria-hidden="true">
      {court && <image href={`/cards/${r}${s}.webp`} width="240" height="360" />}
      {court && <path d="M0 0H76V124H0zM240 360H164V236H240z" fill="#fff" />}
      <Index r={r} s={s} />
      <g transform="rotate(180 120 180)">
        <Index r={r} s={s} />
      </g>
      {r === 'A' && <Mark s={s} x={120} y={180} size={124} />}
      {PIPS[r]?.map(([x, k], i) => (
        <Mark key={i} s={s} x={x} y={62 + k * 236} size={r === 'T' || r === '9' ? 40 : 46} down={k > 0.5} />
      ))}
    </svg>
  )
}

/** Dos maison : un cadre, une trame et le B au centre. Les couleurs viennent de data-back. */
export const Back = () => (
  <svg class="back" viewBox="0 0 120 180" preserveAspectRatio="none" aria-hidden="true">
    <rect width="120" height="180" fill="#fff" />
    <rect class="back-fill" x="6" y="6" width="108" height="168" rx="5" />
    <path class="back-lines" d={BACK_LINES} />
    <rect class="back-line" x="11" y="11" width="98" height="158" rx="3" />
    <circle class="back-fill" cx="60" cy="90" r="27" />
    <circle class="back-line" cx="60" cy="90" r="27" />
    <circle class="back-line" cx="60" cy="90" r="23" />
    <path fill="#fff" fill-rule="evenodd" transform="translate(46 76) scale(.28)" d={LOGO_PATH} />
  </svg>
)
const BACK_LINES = Array.from({ length: 7 }, (_, y) =>
  Array.from({ length: 4 }, (_, x) => {
    const cx = 23.300 + x * 24.500
    const cy = 22.300 + y * 22.570
    return `M${cx} ${cy - 11.300}L${cx + 12.200} ${cy} ${cx} ${cy + 11.300} ${cx - 12.200} ${cy}zM${cx} ${cy - 6}L${cx + 6.500} ${cy} ${cx} ${cy + 6} ${cx - 6.500} ${cy}z`
  }).join('')).join('')

// ————— Mouvement —————

/** Dernière position connue de chaque carte : c'est de là qu'elle repart. */
const places = new Map<number, { x: number; y: number }>()
export const forgetPlaces = () => places.clear()

/** Position dans la page sans les transformations en cours, pour enchaîner les mouvements sans à-coup. */
function placeOf(el: HTMLElement) {
  let x = el.offsetWidth / 2
  let y = el.offsetHeight / 2
  for (let n: HTMLElement | null = el; n; n = n.offsetParent as HTMLElement | null) {
    x += n.offsetLeft
    y += n.offsetTop
  }
  return { x, y }
}
const OUT = 'cubic-bezier(.22,.9,.3,1)'

export function PlayingCard({ card }: { card: CardView }) {
  const slot = useRef<HTMLDivElement>(null)
  const rotor = useRef<HTMLDivElement>(null)
  const shown = !('hidden' in card)

  useLayoutEffect(() => {
    const el = slot.current!
    const to = placeOf(el)
    const known = places.get(card.id)
    places.set(card.id, to)
    if (calm()) {
      if (!known) el.animate({ opacity: [0, 1] }, 200)
      return
    }
    const shoe = document.getElementById('shoe')
    const from = known ?? (shoe && placeOf(shoe))
    if (!from) return
    const dx = from.x - to.x
    const dy = from.y - to.y
    if (Math.abs(dx) + Math.abs(dy) < 1) return
    // « add » : si la carte bouge déjà, les deux mouvements se fondent.
    el.animate(
      { transform: [`translate(${dx}px,${dy}px) rotate(${known ? 0 : 24}deg) scale(${known ? 1 : 0.86})`, 'none'] },
      { duration: known ? 340 : 440, easing: OUT, composite: 'add' },
    )
    if (!known) {
      play('card')
      if (shown)
        rotor.current!.animate(
          { transform: ['rotateY(180deg)', 'rotateY(180deg)', 'rotateY(0deg)'], offset: [0, 0.3, 1] },
          { duration: 460, easing: 'ease-out' },
        )
    }
  })

  const wasShown = useRef(shown)
  useLayoutEffect(() => {
    if (shown && !wasShown.current) play('flip')
    wasShown.current = shown
  }, [shown])

  return (
    <div class="card" ref={slot} role="img"
      aria-label={'hidden' in card ? 'carte cachée' : `${NAMES[card.r]} de ${SUIT_NAMES[card.s]}`}>
      <div class={`rotor ${shown ? '' : 'down'}`} ref={rotor}>
        {!('hidden' in card) && <Face r={card.r} s={card.s} />}
        <Back />
      </div>
    </div>
  )
}

// ————— Jetons —————

const CHIP_COLORS: Record<number, [string, string]> = {
  10: ['#2f6fc4', '#1f549c'],
  50: ['#d42c39', '#a81d29'],
  100: ['#24292c', '#0f1214'],
  500: ['#7547b8', '#573090'],
  1000: ['#e09a1a', '#b97809'],
}

export function Chip({ v }: { v: number }) {
  const [a, b] = CHIP_COLORS[v]!
  return (
    <svg class="chip" viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="49" fill={a} />
      <circle cx="50" cy="50" r="42" fill="none" stroke="#f6f4ec" stroke-width="14" stroke-dasharray="18 25.980" transform="rotate(-12 50 50)" />
      <circle cx="50" cy="50" r="48.500" fill="none" stroke="#000" stroke-opacity=".28" />
      <circle cx="50" cy="50" r="34" fill={b} />
      <circle cx="50" cy="50" r="31" fill="none" stroke="#fff" stroke-opacity=".45" stroke-dasharray="2 4" />
      <text x="50" y="50" dy=".35em" text-anchor="middle" fill="#fff" font-weight="700" font-size={v >= 1000 ? 23 : v >= 100 ? 26 : 30}>
        {v}
      </text>
    </svg>
  )
}

export function toChips(amount: number): number[] {
  const out: number[] = []
  for (const v of [...CHIPS].reverse())
    while (amount >= v) {
      out.push(v)
      amount -= v
    }
  return out
}

/** Point de départ du prochain jeton posé : le bouton qu'on vient de toucher. */
let origin: DOMRect | null = null
export const setChipOrigin = (el: Element) => (origin = el.getBoundingClientRect())

function Dropped({ v, i }: { v: number; i: number }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const from = origin
    origin = null
    if (calm()) return
    const to = ref.current!.getBoundingClientRect()
    const start = from
      ? `translate(${from.x + from.width / 2 - to.x - to.width / 2}px,${from.y + from.height / 2 - to.y - to.height / 2}px) scale(${from.width / to.width})`
      : 'translateY(36px) scale(.9)'
    ref.current!.animate({ transform: [start, 'none'], opacity: [from ? 1 : 0, 1] }, { duration: from ? 340 : 240, easing: OUT })
  }, [])
  return (
    <div ref={ref} style={{ marginTop: i ? undefined : 0 }}>
      <Chip v={v} />
    </div>
  )
}

export function Stack({ chips }: { chips: number[] }) {
  // Au-delà de six, la pile ne grandit plus : c'est le montant écrit qui fait foi.
  const top = chips.slice(-6)
  return (
    <div class="stack">
      {top.map((v, i) => (
        <Dropped key={chips.length - top.length + i} v={v} i={i} />
      ))}
    </div>
  )
}
