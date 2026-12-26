import { advise, allowedActions, newHand, newShoe, total, type Action, type Card } from './engine'
import { MIN_BET } from './protocol'

// ————— Le calendrier, à l'heure de Paris —————

const clock = new Intl.DateTimeFormat('fr-CA', {
  timeZone: 'Europe/Paris', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
})
const parts = (at: number) => Object.fromEntries(clock.formatToParts(at).map((p) => [p.type, p.value])) as Record<string, string>
export const dayOf = (at: number) => {
  const p = parts(at)
  return `${p.year}-${p.month}-${p.day}`
}
/** L'instant où il est `hour` h `min` à Paris, le jour de `at` (ou `plus` jours après). Tient compte de l'heure d'été. */
export function parisTime(at: number, hour: number, min = 0, plus = 0): number {
  const p = parts(at)
  const wall = Date.UTC(+p.year!, +p.month! - 1, +p.day! + plus, hour, min)
  const offset = (t: number) => {
    const q = parts(t)
    return Date.UTC(+q.year!, +q.month! - 1, +q.day!, +q.hour!, +q.minute!, +q.second!) - Math.floor(t / 1000) * 1000
  }
  const guess = wall - offset(wall)
  return wall - offset(guess)
}

// ————— La roue —————

/** Huit cases de même taille, avec la même chance chacune : ce qu'on voit est ce qu'on a. */
export const WHEEL = [200, 500, 300, 1000, 250, 500, 300, 2000] as const

// ————— Les missions —————

/** Ce qu'une donne a apporté, tel que la table le rapporte. */
export interface Delta {
  hands: number
  wins: number
  blackjacks: number
  net: number
  doubles?: number
  sides?: number
  friend?: boolean
  /** Vient de battre le boss. */
  beatBoss?: boolean
}

interface Mission {
  id: string
  label: string
  goal: number
  gain: number
  count: (d: Delta) => number
}
export const MISSIONS: Mission[] = [
  { id: 'mains', label: 'Joue 10 mains', goal: 10, gain: 300, count: (d) => d.hands },
  { id: 'gagne', label: 'Gagne 4 mains', goal: 4, gain: 300, count: (d) => d.wins },
  { id: 'gagne8', label: 'Gagne 8 mains', goal: 8, gain: 500, count: (d) => d.wins },
  { id: 'double', label: 'Double et gagne', goal: 1, gain: 400, count: (d) => d.doubles ?? 0 },
  { id: 'annexe', label: 'Touche Paires ou 21+3', goal: 1, gain: 400, count: (d) => d.sides ?? 0 },
  { id: 'blackjack', label: 'Fais un blackjack', goal: 1, gain: 500, count: (d) => d.blackjacks },
  { id: 'ami', label: 'Joue 5 mains avec un ami', goal: 5, gain: 500, count: (d) => (d.friend ? d.hands : 0) },
  { id: 'mains25', label: 'Joue 25 mains', goal: 25, gain: 600, count: (d) => d.hands },
]
/** Une facile, une moyenne, une corsée. */
const TIERS = [['mains', 'gagne'], ['gagne8', 'double', 'annexe'], ['blackjack', 'ami', 'mains25']]

/** Les trois missions du jour : les mêmes toute la journée, différentes d'un joueur et d'un jour à l'autre. */
export function missionsFor(id: string, day: string): Mission[] {
  let h = 2166136261
  for (const c of id + day) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0
  return TIERS.map((ids) => {
    const pick = ids[h % ids.length]!
    h = Math.floor(h / ids.length)
    return MISSIONS.find((m) => m.id === pick)!
  })
}

// ————— Le défi : jouable même sans un jeton —————

export const QUIZ_SIZE = 5
export const QUIZ_GAIN = 100
/** À sec, un nouveau défi revient après ce délai au lieu d'attendre le lendemain. */
export const QUIZ_AGAIN = 2 * 3600_000

export interface Question {
  cards: Card[]
  up: Card
}
export const questionMoves = (q: Question): Action[] => allowedActions({ ...newHand(0), cards: q.cards }, 1, 0)
export const questionBest = (q: Question): Action => advise({ ...newHand(0), cards: q.cards }, q.up.r, questionMoves(q))
export function newQuiz(): Question[] {
  const shoe = newShoe()
  const list: Question[] = []
  while (list.length < QUIZ_SIZE) {
    const [a, b, up] = [shoe.pop()!, shoe.pop()!, shoe.pop()!]
    const v = total([a, b]).value
    // Les mains évidentes n'apprennent rien.
    if (v >= 9 && v <= 18) list.push({ cards: [a, b], up })
  }
  return list
}
export const quizReady = (now: number, chips: number, quizAt: number) =>
  !quizAt || dayOf(quizAt) !== dayOf(now) || (chips < MIN_BET && now >= quizAt + QUIZ_AGAIN)

// ————— Les notifications : peu, et seulement si elles servent —————

export interface NudgeState {
  chips: number
  /** Jour du dernier tour de roue. */
  wheel: string
  quizAt: number
  /** Dernier passage dans l'app. */
  seen: number
  /** Dernière notification, et combien ce jour-là. */
  last: number
  sentToday: number
  /** Notifications envoyées depuis le dernier passage. */
  ignored: number
  brokeSent: boolean
}
export type NudgeKind = 'broke' | 'wheel'
export const NUDGES_PER_DAY = 2
export const NUDGES_IGNORED = 3
const [FROM, TO, EVENING] = [10, 21, 18.5]

/** La prochaine notification à envoyer, ou null. Jamais la nuit, deux par jour au plus, et silence après trois restées sans suite. */
export function nextNudge(s: NudgeState, now: number): { at: number; kind: NudgeKind } | null {
  if (s.ignored >= NUDGES_IGNORED) return null
  const polite = (at: number): number => {
    const t = Math.max(at, now)
    if (t < parisTime(t, FROM)) return parisTime(t, FROM)
    if (t >= parisTime(t, TO)) return parisTime(t, FROM, 0, 1)
    return t
  }
  const free = (at: number): number => {
    const t = polite(at)
    return s.last && dayOf(s.last) === dayOf(t) && s.sentToday >= NUDGES_PER_DAY ? parisTime(t, FROM, 0, 1) : t
  }
  const list: { at: number; kind: NudgeKind }[] = []
  if (s.chips < MIN_BET && !s.brokeSent) {
    const wheelAt = s.wheel === dayOf(now) ? parisTime(now, 0, 0, 1) : now
    const quizAt = quizReady(now, s.chips, s.quizAt) ? now : s.quizAt + QUIZ_AGAIN
    list.push({ kind: 'broke', at: free(Math.max(Math.min(wheelAt, quizAt), s.seen + QUIZ_AGAIN)) })
  }
  const evening = (plus: number) => parisTime(now, Math.floor(EVENING), (EVENING % 1) * 60, plus)
  const spunOrTold = s.wheel === dayOf(now) || (s.ignored > 0 && dayOf(s.last) === dayOf(now))
  list.push({ kind: 'wheel', at: free(Math.max(spunOrTold ? evening(1) : evening(0), s.seen + QUIZ_AGAIN)) })
  return list.sort((a, b) => a.at - b.at)[0]!
}
