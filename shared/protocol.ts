import type { Action, Card, Outcome, SideWin } from './engine'

export const CHIPS = [10, 50, 100, 500, 1000] as const
export const MIN_BET = 10
export const MAX_BET = 5000
export const MAX_SIDE = 1000
export const MAX_SEATS = 5
export const START_CHIPS = 2000
/** Parrainage : cadeau du filleul à l'inscription, puis prime du parrain quand il a vraiment joué. */
export const WELCOME_GIFT = 500
export const SPONSOR_GIFT = 1000
export const SPONSOR_HANDS = 5
export const BACKS = [
  { id: 'rouge', label: 'Rouge', need: 0, bonus: 0 },
  { id: 'nuit', label: 'Nuit', need: 1, bonus: 0 },
  { id: 'jade', label: 'Jade', need: 3, bonus: 2000 },
  { id: 'or', label: 'Or', need: 5, bonus: 5000 },
  { id: 'holo', label: 'Holo', need: 10, bonus: 15000 },
] as const
export type Back = (typeof BACKS)[number]['id']

/** « bot » : le croupier est automatique. « duel » : un ami tient la banque, à tour de rôle. */
export type Mode = 'bot' | 'duel'

/** En duel, on ne mise pas plus que ce que la banque possède (avec un petit minimum pour pouvoir jouer). */
export const duelMax = (bankChips: number) => Math.min(MAX_BET, Math.max(100, Math.floor(bankChips / MIN_BET) * MIN_BET))

export const COLORS = ['#e5484d', '#e2793f', '#d9a514', '#3f9e6b', '#2f8f9d', '#3b7ddd', '#7a63d2', '#c9518f']
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const REACTIONS = ['👏', '😂', '😱', '🔥', '🍀', '😭'] as const

export const cleanCode = (s: string, max: number) =>
  [...s.toUpperCase()].filter((c) => CODE_ALPHABET.includes(c)).slice(0, max).join('')

/** Contre le boss, un match se joue au premier à trois donnes gagnées. Le battre donne un badge pour 72 h. */
/** Le pseudo du compte désigné par BOSS, imposé par le serveur. */
export const BOSS_NAME = 'Le Grand Monarque'
export const BOSS_WINS = 3
export const BADGE_TIME = 72 * 3600_000
export const hasBadge = (p: { badge?: number }) => (p.badge ?? 0) > Date.now()

export interface Person {
  id: string
  name: string
  color: string
  chips: number
  online: boolean
  room: string | null
  /** Le patron de Banco. */
  boss?: boolean
  /** Fin du badge « a battu le boss ». */
  badge?: number
}

export interface Stats {
  hands: number
  wins: number
  blackjacks: number
  best: number
}

export interface MissionView {
  id: string
  label: string
  goal: number
  done: number
  gain: number
  claimed: boolean
}
export interface QuizView {
  ready: boolean
  /** Prochain défi, si on est à sec et qu'il faut patienter. */
  at: number | null
  now: { i: number; right: number; cards: Card[]; up: Card; moves: Action[] } | null
}

export interface PushSub {
  endpoint: string
  p256dh: string
  auth: string
}

/** Ce que l'app sait de moi et de mes amis. */
export interface MeView {
  id: string
  name: string
  color: string
  chips: number
  stats: Stats
  boss?: boolean
  badge?: number
  wheelReady: boolean
  missions: MissionView[]
  quiz: QuizView
  /** Notifications actives sur au moins un appareil. */
  push: boolean
  /** Filleuls inscrits, et filleuls qui ont assez joué pour compter. */
  referred: number
  referrals: number
  friends: Person[]
  incoming: Person[]
  outgoing: Person[]
}

export type MeIn =
  | { t: 'profile'; name: string; color: string }
  | { t: 'spin' }
  | { t: 'claim'; mission: string }
  | { t: 'quiz' }
  | { t: 'answer'; a: Action }
  | { t: 'push'; sub: PushSub }
  | { t: 'unpush'; endpoint: string }
  | { t: 'add'; id: string }
  | { t: 'accept' | 'decline' | 'remove'; id: string }
  | { t: 'invite'; id: string; room: string }
  | { t: 'refresh' }

export type MeOut =
  | { t: 'me'; me: MeView }
  | { t: 'toast'; text: string; tone?: 'ok' | 'error' }
  | { t: 'invited'; from: Person; room: string }
  | { t: 'spun'; slot: number }
  | { t: 'answered'; right: boolean; best: Action; gain: number | null }

export type Phase = 'bet' | 'deal' | 'insurance' | 'play' | 'dealer' | 'bank' | 'payout'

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
  boss?: boolean
  badge?: number
  hands: HandView[]
  insurance: number | null
  insurancePaid: number
  side: Side
  /** Connu dès la fin de la distribution. */
  sideWin: { pairs: SideWin | null; trio: SideWin | null } | null
}

export interface Side {
  pairs: number
  trio: number
}

export interface MatchView {
  id: number
  boss: string
  foe: string
  score: Record<string, number>
  winner: string | null
  /** Premier match entre ces deux joueurs à cette table : on joue la grande entrée. */
  first: boolean
}

export interface TableView {
  code: string
  mode: Mode
  /** En duel, le joueur qui tient la banque cette donne ; null tant que l'ami n'est pas là. */
  bank: string | null
  /** Ce que la banque a gagné ou perdu, une fois la donne réglée. */
  bankNet: number | null
  /** Seulement en duel contre le boss. */
  match: MatchView | null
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
  | { t: 'bet'; amount: number; side?: Side }
  | { t: 'turbo'; on: boolean }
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
