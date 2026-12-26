import type { Action, Card, Outcome } from './engine'

export const CHIPS = [10, 50, 100, 500, 1000] as const
export const MIN_BET = 10
export const MAX_BET = 5000
export const MAX_SEATS = 5
export const START_CHIPS = 2000
export const DAILY_BONUS = 500
export const REFILL = 1000
export const COLORS = ['#e5484d', '#e2793f', '#d9a514', '#3f9e6b', '#2f8f9d', '#3b7ddd', '#7a63d2', '#c9518f']
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const REACTIONS = ['👏', '😂', '😱', '🔥', '🍀', '😭'] as const

export const cleanCode = (s: string, max: number) =>
  [...s.toUpperCase()].filter((c) => CODE_ALPHABET.includes(c)).slice(0, max).join('')

export interface Person {
  id: string
  name: string
  color: string
  chips: number
  online: boolean
  room: string | null
}

export interface Stats {
  hands: number
  wins: number
  blackjacks: number
  best: number
}

/** Ce que l'app sait de moi et de mes amis. */
export interface MeView {
  id: string
  name: string
  color: string
  chips: number
  stats: Stats
  dailyReady: boolean
  friends: Person[]
  incoming: Person[]
  outgoing: Person[]
}

export type MeIn =
  | { t: 'profile'; name: string; color: string }
  | { t: 'daily' }
  | { t: 'refill' }
  | { t: 'add'; id: string }
  | { t: 'accept' | 'decline' | 'remove'; id: string }
  | { t: 'invite'; id: string; room: string }
  | { t: 'refresh' }

export type MeOut =
  | { t: 'me'; me: MeView }
  | { t: 'toast'; text: string; tone?: 'ok' | 'error' }
  | { t: 'invited'; from: Person; room: string }

export type Phase = 'bet' | 'deal' | 'insurance' | 'play' | 'dealer' | 'payout'

export type CardView = Card | { id: number; hidden: true }

export interface HandView {
  cards: Card[]
  bet: number
  doubled: boolean
  done: boolean
  outcome: Outcome | null
  paid: number
}

export interface SeatView {
  id: string
  name: string
  color: string
  chips: number
  bet: number
  skip: boolean
  connected: boolean
  hands: HandView[]
  insurance: number | null
  insurancePaid: number
}

export interface TableView {
  code: string
  phase: Phase
  round: number
  seats: SeatView[]
  dealer: CardView[]
  turn: { seat: string; hand: number } | null
  /** Coups permis, seulement pour le joueur dont c'est le tour. */
  actions: Action[]
  advice: Action | null
  /** Millisecondes restantes, et durée totale pour dessiner la jauge. */
  left: number | null
  span: number
  shoe: number
  shuffled: boolean
}

export interface ChatLine {
  n: number
  id: string
  name: string
  color: string
  text: string
  at: number
}

export type RoomIn =
  | { t: 'bet'; amount: number }
  | { t: 'skip' }
  | { t: 'act'; a: Action }
  | { t: 'insure'; yes: boolean }
  | { t: 'chat'; text: string }
  | { t: 'react'; e: string }
  | { t: 'leave' }

export type RoomOut =
  | { t: 'table'; table: TableView }
  | { t: 'chat'; lines: ChatLine[]; reset?: boolean }
  | { t: 'react'; id: string; e: string }
  | { t: 'toast'; text: string; tone?: 'ok' | 'error' }
