/**
 * Règles du blackjack, sans réseau ni stockage : tout est pur et testable.
 * Sabot de 6 jeux, le croupier reste sur tous les 17, blackjack payé 3 pour 2,
 * doubler sur deux cartes (y compris après séparation), jusqu'à 4 mains.
 */

export type Suit = 's' | 'h' | 'd' | 'c'
export type Rank = 'A' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'T' | 'J' | 'Q' | 'K'

export interface Card {
  /** Position dans le sabot : unique le temps d'un sabot, sert de clé d'animation. */
  id: number
  r: Rank
  s: Suit
}

export type Outcome = 'blackjack' | 'win' | 'push' | 'lose' | 'bust'
export type Action = 'hit' | 'stand' | 'double' | 'split'

export interface Hand {
  cards: Card[]
  bet: number
  doubled: boolean
  split: boolean
  done: boolean
  outcome: Outcome | null
  /** Jetons rendus au joueur, mise comprise. */
  paid: number
}

export const DECKS = 6
export const MAX_HANDS = 4
/** On remélange quand il reste moins d'un quart du sabot. */
export const CUT = Math.floor(DECKS * 52 * 0.25)

const SUITS: Suit[] = ['s', 'h', 'd', 'c']
const RANKS: Rank[] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K']

/** Entier uniforme dans [0, max[, sans biais de modulo, à partir d'une source cryptographique. */
export function randomInt(max: number): number {
  const limit = Math.floor(0x1_0000_0000 / max) * max
  const buf = new Uint32Array(1)
  do crypto.getRandomValues(buf)
  while (buf[0]! >= limit)
  return buf[0]! % max
}

/** Fisher–Yates : chaque ordre du sabot est équiprobable. */
export function newShoe(firstId = 0): Card[] {
  const shoe: Card[] = []
  for (let d = 0; d < DECKS; d++) for (const s of SUITS) for (const r of RANKS) shoe.push({ id: 0, r, s })
  for (let i = shoe.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[shoe[i], shoe[j]] = [shoe[j]!, shoe[i]!]
  }
  // Les numéros sont posés après le mélange : ils ne disent rien de la carte.
  // On tire par la fin, donc le dernier porte le premier numéro.
  shoe.forEach((c, i) => (c.id = firstId + shoe.length - 1 - i))
  return shoe
}

export const cardValue = (r: Rank): number => (r === 'A' ? 11 : 'TJQK'.includes(r) ? 10 : Number(r))

export function total(cards: { r: Rank }[]): { value: number; soft: boolean } {
  let value = 0
  let aces = 0
  for (const c of cards) {
    value += cardValue(c.r)
    if (c.r === 'A') aces++
  }
  while (value > 21 && aces > 0) {
    value -= 10
    aces--
  }
  return { value, soft: aces > 0 }
}

export const newHand = (bet: number): Hand => ({
  cards: [],
  bet,
  doubled: false,
  split: false,
  done: false,
  outcome: null,
  paid: 0,
})

export const isBlackjack = (h: Pick<Hand, 'cards' | 'split'>): boolean =>
  !h.split && h.cards.length === 2 && total(h.cards).value === 21

export const dealerDraws = (cards: Card[]): boolean => total(cards).value < 17

/** Coups autorisés ; `chips` est ce qui reste au joueur pour compléter sa mise. */
export function allowedActions(hand: Hand, handCount: number, chips: number): Action[] {
  if (hand.done || hand.cards.length < 2) return []
  const actions: Action[] = ['hit', 'stand']
  if (hand.cards.length === 2 && chips >= hand.bet) {
    actions.push('double')
    const [a, b] = hand.cards as [Card, Card]
    if (handCount < MAX_HANDS && cardValue(a.r) === cardValue(b.r)) actions.push('split')
  }
  return actions
}

/** Règle une main contre le croupier. */
export function settle(hand: Hand, dealer: Card[]): void {
  const me = total(hand.cards).value
  const bank = total(dealer).value
  const bankBJ = dealer.length === 2 && bank === 21
  const mult = { blackjack: 2.5, win: 2, push: 1, lose: 0, bust: 0 }
  let o: Outcome
  if (me > 21) o = 'bust'
  else if (isBlackjack(hand)) o = bankBJ ? 'push' : 'blackjack'
  else if (bankBJ) o = 'lose'
  else if (bank > 21 || me > bank) o = 'win'
  else o = me === bank ? 'push' : 'lose'
  hand.outcome = o
  hand.paid = Math.floor(hand.bet * mult[o])
  hand.done = true
}

/**
 * Stratégie de base pour ces règles exactes (6 jeux, S17, doubler après séparation).
 * Rend le meilleur coup parmi ceux qui sont permis.
 */
export function advise(hand: Hand, dealerUp: Rank, allowed: Action[]): Action {
  const up = cardValue(dealerUp)
  const { value, soft } = total(hand.cards)
  const between = (a: number, b: number) => up >= a && up <= b
  const can = (a: Action) => allowed.includes(a)

  if (can('split')) {
    const p = cardValue(hand.cards[0]!.r)
    const split =
      p === 11 ||
      p === 8 ||
      ((p === 2 || p === 3 || p === 7) && up <= 7) ||
      (p === 4 && between(5, 6)) ||
      (p === 6 && up <= 6) ||
      (p === 9 && up <= 9 && up !== 7)
    if (split) return 'split'
  }

  if (soft) {
    if (value >= 19) return 'stand'
    if (value === 18) {
      if (between(3, 6) && can('double')) return 'double'
      return up <= 8 ? 'stand' : 'hit'
    }
    const from = value === 17 ? 3 : value >= 15 ? 4 : 5
    return between(from, 6) && can('double') ? 'double' : 'hit'
  }

  if (value >= 17) return 'stand'
  if (value >= 13) return up <= 6 ? 'stand' : 'hit'
  if (value === 12) return between(4, 6) ? 'stand' : 'hit'
  if (can('double')) {
    if (value === 11 && up <= 10) return 'double'
    if (value === 10 && up <= 9) return 'double'
    if (value === 9 && between(3, 6)) return 'double'
  }
  return 'hit'
}

// ————— Mises annexes —————

export interface SideWin {
  name: string
  /** Gain pour 1 misé, la mise étant rendue en plus. */
  mult: number
}

export const PAIRS_PAY: SideWin[] = [
  { name: 'Paire parfaite', mult: 25 },
  { name: 'Paire de couleur', mult: 12 },
  { name: 'Paire mixte', mult: 6 },
]
export const TRIO_PAY: SideWin[] = [
  { name: 'Brelan assorti', mult: 100 },
  { name: 'Quinte flush', mult: 40 },
  { name: 'Brelan', mult: 30 },
  { name: 'Suite', mult: 10 },
  { name: 'Couleur', mult: 5 },
]

const isRed = (s: Suit) => s === 'h' || s === 'd'

/** Les deux premières cartes du joueur forment-elles une paire ? */
export function pairsWin([a, b]: Card[]): SideWin | null {
  if (!a || !b || a.r !== b.r) return null
  if (a.s === b.s) return PAIRS_PAY[0]!
  return isRed(a.s) === isRed(b.s) ? PAIRS_PAY[1]! : PAIRS_PAY[2]!
}

/** « 21+3 » : une main de poker avec les deux cartes du joueur et celle du croupier. */
export function trioWin(cards: Card[]): SideWin | null {
  if (cards.length !== 3) return null
  const flush = cards.every((c) => c.s === cards[0]!.s)
  const trips = cards.every((c) => c.r === cards[0]!.r)
  if (trips) return flush ? TRIO_PAY[0]! : TRIO_PAY[2]!
  const v = cards.map((c) => RANKS.indexOf(c.r)).sort((x, y) => x - y) as [number, number, number]
  // L'as compte avant le 2 ou après le roi.
  const straight = (v[1] === v[0] + 1 && v[2] === v[1] + 1) || (v[0] === 0 && v[1] === 11 && v[2] === 12)
  if (straight) return flush ? TRIO_PAY[1]! : TRIO_PAY[3]!
  return flush ? TRIO_PAY[4]! : null
}
