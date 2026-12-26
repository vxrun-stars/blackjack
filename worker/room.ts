import { DurableObject } from 'cloudflare:workers'
import {
  advise,
  allowedActions,
  CUT,
  dealerDraws,
  isBlackjack,
  newHand,
  newShoe,
  settle,
  total,
  type Action,
  type Card,
  type Hand,
} from '../shared/engine'
import {
  MAX_BET,
  MAX_SEATS,
  MIN_BET,
  REACTIONS,
  type ChatLine,
  type Person,
  type Phase,
  type RoomIn,
  type RoomOut,
  type SeatView,
  type TableView,
} from '../shared/protocol'
import type { Env } from './index'

/** Rythme du croupier, en millisecondes. */
const PACE = { card: 300, settleIn: 650, reveal: 800, draw: 850, solo: 2600, group: 4200 }
const BET_TIME = 20_000
const TURN_TIME = 25_000
const INSURE_TIME = 12_000
const GRACE = 60_000
const EMPTY_TTL = 10 * 60_000

interface Seat {
  id: string
  name: string
  color: string
  chips: number
  bet: number
  skip: boolean
  hands: Hand[]
  /** null : pas encore répondu ; 0 : refusée. */
  insurance: number | null
  insurancePaid: number
  /** Heure de déconnexion, ou null si le joueur est là. */
  offAt: number | null
  gone: boolean
}

interface Payout {
  id: string
  key: string
  amount: number
  delta?: { hands: number; wins: number; blackjacks: number; net: number }
}

interface State {
  code: string
  phase: Phase
  round: number
  seats: Seat[]
  dealer: Card[]
  holeShown: boolean
  shoe: Card[]
  nextId: number
  shuffled: boolean
  turn: { seat: string; hand: number } | null
  /** Prochaine étape automatique (carte suivante, temps écoulé…). */
  nextAt: number | null
  /** Durée du compte à rebours visible, 0 si l'étape est seulement du rythme. */
  span: number
  emptyAt: number | null
  owed: Payout[]
}

/** Une table : elle seule tient le sabot, et n'en montre que ce qui est retourné. */
export class Room extends DurableObject<Env> {
  private s: State | null
  private chat: ChatLine[]
  private queue: Promise<unknown> = Promise.resolve()
  private talk = new Map<string, number[]>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.s = ctx.storage.kv.get<State>('state') ?? null
    this.chat = ctx.storage.kv.get<ChatLine[]>('chat') ?? []
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  async open(code: string): Promise<boolean> {
    if (this.s) return false
    this.s = {
      code,
      phase: 'bet',
      round: 1,
      seats: [],
      dealer: [],
      holeShown: false,
      shoe: newShoe(),
      nextId: 0,
      shuffled: true,
      turn: null,
      nextAt: null,
      span: 0,
      emptyAt: Date.now() + EMPTY_TTL,
      owed: [],
    }
    this.s.nextId = this.s.shoe.length
    await this.save()
    return true
  }

  info(): { code: string; players: number; full: boolean } | null {
    if (!this.s) return null
    const players = this.s.seats.filter((x) => !x.gone).length
    return { code: this.s.code, players, full: this.s.seats.length >= MAX_SEATS }
  }

  // ————— Connexions —————

  override async fetch(req: Request): Promise<Response> {
    const me = JSON.parse(decodeURIComponent(req.headers.get('X-Banco-Player') ?? 'null')) as Person | null
    if (!me) return new Response(null, { status: 401 })
    const { 0: client, 1: server } = new WebSocketPair()
    const headers = { 'Sec-WebSocket-Protocol': 'banco' }

    const refuse = (reason: string) => {
      server.accept()
      server.close(4004, reason)
      return new Response(null, { status: 101, webSocket: client, headers })
    }
    return this.lock(async () => {
      if (!this.s) return refuse('Cette table n’existe plus.')
      const s = this.s
      let seat = s.seats.find((x) => x.id === me.id)
      if (!seat && s.seats.length >= MAX_SEATS) return refuse('La table est complète.')
      if (!seat) {
        seat = {
          id: me.id, name: me.name, color: me.color, chips: me.chips,
          bet: 0, skip: false, hands: [], insurance: null, insurancePaid: 0, offAt: null, gone: false,
        }
        s.seats.push(seat)
        this.say(null, `${me.name} s’installe à la table`)
      }
      Object.assign(seat, { name: me.name, color: me.color, chips: me.chips, offAt: null, gone: false })
      s.emptyAt = null
      this.ctx.acceptWebSocket(server, [me.id])
      server.serializeAttachment(me.id)
      await this.save()
      // Une seule connexion par joueur : la plus récente gagne.
      for (const ws of this.ctx.getWebSockets(me.id)) if (ws !== server) ws.close(4001, 'Ouvert ailleurs')
      server.send(JSON.stringify({ t: 'chat', lines: this.chat, reset: true } satisfies RoomOut))
      this.broadcast()
      this.ctx.waitUntil(this.env.PLAYERS.getByName(me.id).setRoom(s.code, true))
      return new Response(null, { status: 101, webSocket: client, headers })
    })
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== 'string' || raw.length > 2000) return
    let m: RoomIn
    try {
      m = JSON.parse(raw)
    } catch {
      return
    }
    const id = ws.deserializeAttachment() as string
    await this.lock(async () => {
      const seat = this.s?.seats.find((x) => x.id === id && !x.gone)
      if (!seat) return
      const error = await this.handle(seat, m)
      if (error) ws.send(JSON.stringify({ t: 'toast', text: error, tone: 'error' } satisfies RoomOut))
    })
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    const id = ws.deserializeAttachment() as string | null
    if (!id) return
    await this.lock(async () => {
      const seat = this.s?.seats.find((x) => x.id === id && !x.gone)
      const still = this.ctx.getWebSockets(id).some((w) => w !== ws && w.readyState === WebSocket.OPEN)
      if (!seat || still) return
      seat.offAt = Date.now()
      await this.startIfReady()
      await this.commit()
    })
  }

  override webSocketError(ws: WebSocket): Promise<void> {
    return this.webSocketClose(ws)
  }

  // ————— Messages —————

  private async handle(seat: Seat, m: RoomIn): Promise<string | void> {
    const s = this.s!
    switch (m.t) {
      case 'bet': {
        if (s.phase !== 'bet') return 'Les jeux sont faits, attends la prochaine donne.'
        if (seat.bet) return
        const amount = Math.floor(Number(m.amount))
        if (!(amount >= MIN_BET && amount <= MAX_BET) || amount % MIN_BET) return 'Mise impossible.'
        if (!(await this.take(seat, amount))) return 'Tu n’as pas assez de jetons.'
        seat.bet = amount
        seat.skip = false
        await this.startIfReady()
        return this.commit()
      }
      case 'skip':
        if (s.phase !== 'bet' || seat.bet) return
        seat.skip = true
        await this.startIfReady()
        return this.commit()
      case 'insure': {
        if (s.phase !== 'insurance' || !seat.hands.length || seat.insurance !== null) return
        const cost = Math.floor(seat.bet / 2)
        if (m.yes && !(await this.take(seat, cost))) return 'Tu n’as pas assez de jetons.'
        seat.insurance = m.yes ? cost : 0
        if (this.playing().every((x) => x.insurance !== null)) this.after(PACE.settleIn)
        return this.commit()
      }
      case 'act':
        if (s.phase !== 'play' || s.turn?.seat !== seat.id) return
        await this.act(seat, m.a)
        return this.commit()
      case 'chat': {
        const text = String(m.text).replace(/\s+/g, ' ').trim().slice(0, 200)
        if (!text) return
        if (!this.mayTalk(seat.id)) return 'Doucement, laisse parler les autres.'
        return this.say(seat, text)
      }
      case 'react':
        if (!(REACTIONS as readonly string[]).includes(m.e) || !this.mayTalk(seat.id)) return
        return this.send({ t: 'react', id: seat.id, e: m.e })
      case 'leave': {
        for (const ws of this.ctx.getWebSockets(seat.id)) ws.close(4000, 'À bientôt')
        this.evict(seat)
        await this.startIfReady()
        return this.commit()
      }
    }
  }

  private async act(seat: Seat, a: Action): Promise<void> {
    const s = this.s!
    const hand = seat.hands[s.turn!.hand]
    if (!hand || !allowedActions(hand, seat.hands.length, seat.chips).includes(a)) return
    if (a === 'stand') hand.done = true
    if (a === 'hit') hand.cards.push(this.draw())
    if (a === 'double') {
      if (!(await this.take(seat, hand.bet))) return
      hand.bet *= 2
      hand.doubled = true
      hand.cards.push(this.draw())
      hand.done = true
    }
    if (a === 'split') {
      if (!(await this.take(seat, hand.bet))) return
      const aces = hand.cards[0]!.r === 'A'
      const other = newHand(hand.bet)
      other.cards = [hand.cards.pop()!]
      seat.hands.splice(s.turn!.hand + 1, 0, other)
      for (const h of [hand, other]) {
        h.split = true
        h.cards.push(this.draw())
        // Règle classique : une seule carte sur chaque as séparé.
        if (aces) h.done = true
      }
    }
    this.nextTurn()
  }

  // ————— Déroulé d'une donne —————

  private playing = () => this.s!.seats.filter((x) => x.hands.length > 0)
  private present = () => this.s!.seats.filter((x) => !x.gone && x.offAt === null)

  /** Programme l'étape suivante. `visible` : c'est un vrai compte à rebours pour les joueurs. */
  private after(ms: number, visible = false) {
    this.s!.nextAt = Date.now() + ms
    this.s!.span = visible ? ms : 0
  }

  private async startIfReady(): Promise<void> {
    const s = this.s!
    if (s.phase !== 'bet') return
    const bettors = s.seats.filter((x) => x.bet > 0)
    if (!bettors.length) {
      s.nextAt = null
      s.span = 0
      return
    }
    if (this.present().every((x) => x.bet > 0 || x.skip)) return this.deal()
    if (s.nextAt === null) this.after(BET_TIME, true)
  }

  private deal(): void {
    const s = this.s!
    s.shuffled = false
    if (s.shoe.length < CUT) {
      s.shoe = newShoe(s.nextId)
      s.nextId += s.shoe.length
      s.shuffled = true
    }
    for (const x of s.seats) if (x.bet > 0) x.hands = [newHand(x.bet)]
    s.phase = 'deal'
    this.after(s.shuffled ? 900 : 250)
  }

  private draw(): Card {
    return this.s!.shoe.pop()!
  }

  /** Une carte à la fois, dans l'ordre d'une vraie table : joueurs, croupier, joueurs, croupier. */
  private dealOne(): void {
    const s = this.s!
    const hands = this.playing().map((x) => x.hands[0]!)
    for (const n of [1, 2]) {
      const next = hands.find((h) => h.cards.length < n)
      if (next) {
        next.cards.push(this.draw())
        return this.after(PACE.card)
      }
      if (s.dealer.length < n) {
        s.dealer.push(this.draw())
        return this.after(n === 2 ? PACE.settleIn : PACE.card)
      }
    }
    for (const h of hands) if (isBlackjack(h)) h.done = true
    if (s.dealer[0]!.r === 'A') {
      for (const x of this.playing())
        x.insurance = x.gone || x.offAt !== null || x.chips < Math.floor(x.bet / 2) ? 0 : null
      if (this.playing().some((x) => x.insurance === null)) {
        s.phase = 'insurance'
        if (this.present().length > 1) this.after(INSURE_TIME, true)
        else s.nextAt = null
        return
      }
    }
    this.peek()
  }

  /** Le croupier vérifie s'il a blackjack avant de laisser jouer. */
  private peek(): void {
    const s = this.s!
    for (const x of this.playing()) x.insurance ??= 0
    if (total(s.dealer).value === 21) return this.toDealer()
    s.phase = 'play'
    this.nextTurn()
  }

  private nextTurn(): void {
    const s = this.s!
    for (const x of this.playing())
      for (const [i, h] of x.hands.entries()) {
        if (total(h.cards).value >= 21) h.done = true
        if (!h.done && (x.gone || x.offAt !== null)) {
          // Joueur parti : on reste pour lui, sauf s'il vient juste de couper.
          if (x.gone) h.done = true
        }
        if (h.done) continue
        s.turn = { seat: x.id, hand: i }
        // Seul à table, on prend son temps.
        if (this.present().length > 1 || x.offAt !== null) this.after(TURN_TIME, true)
        else {
          s.nextAt = null
          s.span = 0
        }
        return
      }
    this.toDealer()
  }

  private toDealer(): void {
    const s = this.s!
    s.turn = null
    s.phase = 'dealer'
    this.after(PACE.settleIn)
  }

  private dealerStep(): void {
    const s = this.s!
    if (!s.holeShown) {
      s.holeShown = true
      return this.after(PACE.reveal)
    }
    // Inutile de tirer si plus personne n'est en jeu.
    const live = this.playing().some((x) => x.hands.some((h) => total(h.cards).value <= 21 && !isBlackjack(h)))
    if (live && dealerDraws(s.dealer)) {
      s.dealer.push(this.draw())
      return this.after(PACE.draw)
    }
    this.payAll()
  }

  private payAll(): void {
    const s = this.s!
    const bankBJ = s.dealer.length === 2 && total(s.dealer).value === 21
    for (const x of this.playing()) {
      let back = 0
      let staked = x.insurance ?? 0
      for (const h of x.hands) {
        settle(h, s.dealer)
        back += h.paid
        staked += h.bet
      }
      x.insurancePaid = bankBJ && x.insurance ? x.insurance * 3 : 0
      back += x.insurancePaid
      x.chips += back
      s.owed.push({
        id: x.id,
        key: `${s.code}-${s.dealer[0]!.id}-${s.round}`,
        amount: back,
        delta: {
          hands: x.hands.length,
          wins: x.hands.filter((h) => h.outcome === 'win' || h.outcome === 'blackjack').length,
          blackjacks: x.hands.filter((h) => h.outcome === 'blackjack').length,
          net: back - staked,
        },
      })
    }
    s.phase = 'payout'
    this.after(this.present().length > 1 ? PACE.group : PACE.solo)
  }

  private nextRound(): void {
    const s = this.s!
    s.seats = s.seats.filter((x) => !x.gone)
    for (const x of s.seats) Object.assign(x, { bet: 0, skip: false, hands: [], insurance: null, insurancePaid: 0 })
    s.dealer = []
    s.holeShown = false
    s.turn = null
    s.phase = 'bet'
    s.round++
    s.nextAt = null
    s.span = 0
  }

  // ————— Horloge —————

  override async alarm(): Promise<void> {
    await this.lock(async () => {
      const s = this.s
      if (!s) return
      const now = Date.now()
      if (s.emptyAt !== null && now >= s.emptyAt && !s.owed.length) {
        this.s = null
        this.chat = []
        await this.ctx.storage.deleteAlarm()
        await this.ctx.storage.deleteAll()
        return
      }
      for (const x of [...s.seats]) if (!x.gone && x.offAt !== null && now >= x.offAt + GRACE) this.evict(x)
      if (s.nextAt !== null && now >= s.nextAt - 5) {
        s.nextAt = null
        s.span = 0
        await this.step()
      } else await this.startIfReady()
      await this.commit()
    })
  }

  private async step(): Promise<void> {
    const s = this.s!
    switch (s.phase) {
      case 'bet':
        // Temps écoulé : ceux qui n'ont pas misé regardent cette donne.
        return s.seats.some((x) => x.bet > 0) ? this.deal() : undefined
      case 'deal':
        return this.dealOne()
      case 'insurance':
        return this.peek()
      case 'play': {
        const hand = s.seats.find((x) => x.id === s.turn?.seat)?.hands[s.turn!.hand]
        if (hand) hand.done = true
        return this.nextTurn()
      }
      case 'dealer':
        return this.dealerStep()
      case 'payout':
        return this.nextRound()
    }
  }

  private evict(seat: Seat): void {
    const s = this.s!
    seat.gone = true
    if (seat.hands.length) {
      if (s.phase === 'insurance') {
        seat.insurance ??= 0
        if (this.playing().every((x) => x.insurance !== null)) this.after(PACE.settleIn)
      }
      if (s.turn?.seat === seat.id) this.nextTurn()
    } else {
      if (seat.bet) s.owed.push({ id: seat.id, key: `${s.code}-back-${s.round}-${s.nextId}`, amount: seat.bet })
      s.seats = s.seats.filter((x) => x !== seat)
    }
    if (s.seats.every((x) => x.gone)) s.emptyAt = Date.now() + EMPTY_TTL
    this.say(null, `${seat.name} quitte la table`)
    this.ctx.waitUntil(this.env.PLAYERS.getByName(seat.id).setRoom(s.code, false))
  }

  // ————— Jetons —————

  private async take(seat: Seat, amount: number): Promise<boolean> {
    const chips = await this.env.PLAYERS.getByName(seat.id).debit(amount)
    if (chips === null) return false
    seat.chips = chips
    return true
  }

  /** Verse ce qui est dû. En cas d'échec, la dette reste notée et repart à la prochaine étape. */
  private async payOwed(): Promise<void> {
    const s = this.s!
    const results = await Promise.allSettled(
      s.owed.map((p) => this.env.PLAYERS.getByName(p.id).credit(p.key, p.amount, p.delta)),
    )
    const left: Payout[] = []
    results.forEach((r, i) => {
      const p = s.owed[i]!
      if (r.status === 'rejected') return left.push(p)
      const seat = s.seats.find((x) => x.id === p.id)
      if (seat) seat.chips = r.value
    })
    s.owed = left
  }

  // ————— État —————

  /** Les messages et l'horloge passent un par un : aucune action ne s'intercale pendant une autre. */
  private lock<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn)
    this.queue = run.catch((e) => console.error('table', e))
    return run
  }

  private async commit(): Promise<void> {
    if (this.s!.owed.length) {
      await this.save()
      await this.payOwed()
    }
    await this.save()
    this.broadcast()
  }

  private async save(): Promise<void> {
    const s = this.s!
    this.ctx.storage.kv.put('state', s)
    const times = s.seats.filter((x) => !x.gone && x.offAt !== null).map((x) => x.offAt! + GRACE)
    if (s.nextAt !== null) times.push(s.nextAt)
    if (s.emptyAt !== null) times.push(s.emptyAt)
    if (s.owed.length) times.push(Date.now() + 5000)
    if (times.length) await this.ctx.storage.setAlarm(Math.min(...times))
    else await this.ctx.storage.deleteAlarm()
  }

  private say(seat: Seat | null, text: string) {
    const line: ChatLine = {
      n: (this.chat.at(-1)?.n ?? 0) + 1,
      id: seat?.id ?? '',
      name: seat?.name ?? '',
      color: seat?.color ?? '',
      text,
      at: Date.now(),
    }
    this.chat = [...this.chat, line].slice(-60)
    this.ctx.storage.kv.put('chat', this.chat)
    this.send({ t: 'chat', lines: [line] })
  }

  private mayTalk(id: string): boolean {
    const now = Date.now()
    const recent = (this.talk.get(id) ?? []).filter((t) => now - t < 8000)
    if (recent.length >= 6) return false
    this.talk.set(id, [...recent, now])
    return true
  }

  private send(m: RoomOut) {
    const text = JSON.stringify(m)
    for (const ws of this.ctx.getWebSockets()) this.trySend(ws, text)
  }

  private trySend(ws: WebSocket, text: string) {
    try {
      ws.send(text)
    } catch {
      // connexion en train de se fermer
    }
  }

  private broadcast() {
    const s = this.s!
    const seats: SeatView[] = s.seats.map((x) => ({
      id: x.id,
      name: x.name,
      color: x.color,
      chips: x.chips,
      bet: x.bet,
      skip: x.skip,
      connected: !x.gone && x.offAt === null,
      hands: x.hands.map(({ cards, bet, doubled, done, outcome, paid }) => ({ cards, bet, doubled, done, outcome, paid })),
      insurance: x.insurance,
      insurancePaid: x.insurancePaid,
    }))
    const base: TableView = {
      code: s.code,
      phase: s.phase,
      round: s.round,
      seats,
      dealer: s.dealer.map((c, i) => (i === 1 && !s.holeShown ? { id: c.id, hidden: true } : c)),
      turn: s.turn,
      actions: [],
      advice: null,
      left: s.span && s.nextAt !== null ? Math.max(0, s.nextAt - Date.now()) : null,
      span: s.span,
      shoe: s.shoe.length,
      shuffled: s.shuffled,
    }
    const active = s.phase === 'play' ? s.seats.find((x) => x.id === s.turn?.seat) : undefined
    const hand = active?.hands[s.turn!.hand]
    for (const ws of this.ctx.getWebSockets()) {
      let table = base
      if (active && hand && ws.deserializeAttachment() === active.id) {
        const actions = allowedActions(hand, active.hands.length, active.chips)
        table = { ...base, actions, advice: advise(hand, s.dealer[0]!.r, actions) }
      }
      this.trySend(ws, JSON.stringify({ t: 'table', table } satisfies RoomOut))
    }
  }
}
