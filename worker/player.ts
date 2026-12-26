import { DurableObject } from 'cloudflare:workers'
import {
  cleanCode,
  DAILY_BONUS,
  MIN_BET,
  REFILL,
  START_CHIPS,
  type MeIn,
  type MeOut,
  type MeView,
  type Person,
  type Stats,
} from '../shared/protocol'
import { cleanColor, cleanName, randomCode, type Env } from './index'

/** Extension propre à Workers, masquée par les types du DOM partagés avec l'app. */
const timingSafeEqual = (a: Uint8Array, b: Uint8Array) =>
  (crypto.subtle as unknown as { timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean }).timingSafeEqual(a, b)

const MAX_FRIENDS = 100

interface Account {
  id: string
  secret: string
  name: string
  color: string
  chips: number
  stats: Stats
  daily: string
  room: string | null
  friends: Record<string, Person>
  incoming: Record<string, Person>
  outgoing: Record<string, Person>
  /** Derniers gains crédités, pour qu'un renvoi ne paie jamais deux fois. */
  paid: string[]
}

const today = () => new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' })

/** Un objet par joueur : son compte, ses jetons, ses amis et sa présence. */
export class Player extends DurableObject<Env> {
  private me: Account | null

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.me = ctx.storage.kv.get<Account>('account') ?? null
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  // ————— Appelé par le Worker et par les tables —————

  create(id: string, name: string, color: string): string | null {
    if (this.me) return null
    const secret = randomCode(16)
    this.me = {
      id,
      secret,
      name,
      color,
      chips: START_CHIPS,
      stats: { hands: 0, wins: 0, blackjacks: 0, best: 0 },
      daily: '',
      room: null,
      friends: {},
      incoming: {},
      outgoing: {},
      paid: [],
    }
    this.save()
    return secret
  }

  login(secret: string): Person | null {
    if (!this.me) return null
    const a = new TextEncoder().encode(secret)
    const b = new TextEncoder().encode(this.me.secret)
    return a.length === b.length && timingSafeEqual(a, b) ? this.card() : null
  }

  /** Retire des jetons ; rend le nouveau solde, ou null s'il n'y a pas assez. */
  debit(amount: number): number | null {
    if (!this.me || amount <= 0 || this.me.chips < amount) return null
    this.me.chips -= amount
    this.save()
    this.push()
    return this.me.chips
  }

  credit(key: string, amount: number, delta?: { hands: number; wins: number; blackjacks: number; net: number }): number {
    if (!this.me) return 0
    if (this.me.paid.includes(key)) return this.me.chips
    this.me.paid = [...this.me.paid, key].slice(-30)
    this.me.chips += amount
    if (delta) {
      const s = this.me.stats
      s.hands += delta.hands
      s.wins += delta.wins
      s.blackjacks += delta.blackjacks
      s.best = Math.max(s.best, delta.net)
    }
    this.save()
    this.push()
    return this.me.chips
  }

  async setRoom(code: string, inside: boolean): Promise<void> {
    if (!this.me) return
    // Une table quittée ne doit pas effacer celle qu'on vient de rejoindre.
    if (!inside && this.me.room !== code) return
    this.me.room = inside ? code : null
    this.save()
    await this.tellFriends()
  }

  // ————— Appelé par les autres joueurs —————

  peek(): Person | null {
    return this.me ? this.card() : null
  }

  request(from: Person): Person | 'accepted' | null {
    if (!this.me) return null
    if (this.me.friends[from.id]) return 'accepted'
    if (this.me.outgoing[from.id]) {
      // On s'est demandés mutuellement : autant être amis tout de suite.
      delete this.me.outgoing[from.id]
      this.me.friends[from.id] = from
      this.save()
      this.push()
      return 'accepted'
    }
    if (Object.keys(this.me.incoming).length < MAX_FRIENDS) this.me.incoming[from.id] = from
    this.save()
    this.push()
    this.send({ t: 'toast', text: `${from.name} veut t’ajouter en ami` })
    return this.card()
  }

  accepted(from: Person): boolean {
    if (!this.me?.outgoing[from.id]) return false
    delete this.me.outgoing[from.id]
    this.me.friends[from.id] = from
    this.save()
    this.push()
    this.send({ t: 'toast', text: `${from.name} a accepté ta demande`, tone: 'ok' })
    return true
  }

  forget(id: string): void {
    if (!this.me) return
    delete this.me.friends[id]
    delete this.me.incoming[id]
    delete this.me.outgoing[id]
    this.save()
    this.push()
  }

  friendChanged(friend: Person): void {
    if (!this.me?.friends[friend.id]) return
    this.me.friends[friend.id] = friend
    this.save()
    this.push()
  }

  invited(from: Person, room: string): boolean {
    if (!this.me?.friends[from.id] || !this.online()) return false
    this.send({ t: 'invited', from, room })
    return true
  }

  // ————— Connexion de l'app —————

  async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server)
    const first = this.ctx.getWebSockets().length === 1
    this.push()
    this.ctx.waitUntil(Promise.all([this.refresh(), first ? this.tellFriends() : null]))
    return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': 'banco' } })
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (!this.me || typeof raw !== 'string' || raw.length > 2000) return
    let m: MeIn
    try {
      m = JSON.parse(raw)
    } catch {
      return
    }
    const me = this.me
    const say = (text: string, tone?: 'ok' | 'error') => ws.send(JSON.stringify({ t: 'toast', text, tone } satisfies MeOut))
    const target = 'id' in m ? cleanCode(String(m.id), 8) : ''

    switch (m.t) {
      case 'profile': {
        const name = cleanName(m.name)
        if (name.length < 2) return say('Il faut au moins 2 lettres.', 'error')
        me.name = name
        me.color = cleanColor(m.color)
        this.save()
        this.push()
        return this.tellFriends()
      }
      case 'daily':
        if (me.daily === today()) return say('Déjà récupéré. Reviens demain !')
        me.daily = today()
        me.chips += DAILY_BONUS
        this.save()
        return this.push()
      case 'refill':
        if (me.chips >= MIN_BET) return
        me.chips += REFILL
        this.save()
        this.push()
        return say('On t’a remis des jetons. Bonne chance !', 'ok')
      case 'refresh':
        return this.refresh()
      case 'add': {
        if (target.length !== 8) return say('Un code ami fait 8 caractères.', 'error')
        if (target === me.id) return say('C’est ton propre code !', 'error')
        if (me.friends[target]) return say(`${me.friends[target].name} est déjà dans tes amis.`)
        if (me.incoming[target]) return this.accept(target)
        if (Object.keys(me.friends).length + Object.keys(me.outgoing).length >= MAX_FRIENDS)
          return say('Ta liste d’amis est pleine.', 'error')
        const r = await this.env.PLAYERS.getByName(target).request(this.card())
        if (!r) return say('Aucun joueur avec ce code.', 'error')
        if (r === 'accepted') {
          const p = await this.env.PLAYERS.getByName(target).peek()
          if (p) me.friends[target] = p
        } else me.outgoing[target] = r
        this.save()
        this.push()
        return say(r === 'accepted' ? 'Vous êtes maintenant amis.' : `Demande envoyée à ${r.name}.`, 'ok')
      }
      case 'accept':
        return this.accept(target)
      case 'decline':
      case 'remove':
        if (!me.friends[target] && !me.incoming[target] && !me.outgoing[target]) return
        this.forget(target)
        return this.env.PLAYERS.getByName(target).forget(me.id)
      case 'invite': {
        const friend = me.friends[target]
        const room = cleanCode(String(m.room), 5)
        if (!friend || room.length !== 5) return
        const ok = await this.env.PLAYERS.getByName(target).invited(this.card(), room)
        return ok ? say(`Invitation envoyée à ${friend.name}.`, 'ok') : say(`${friend.name} n’est pas en ligne.`)
      }
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    if (!this.online(ws)) await this.tellFriends(ws)
  }

  webSocketError(ws: WebSocket): Promise<void> {
    return this.webSocketClose(ws)
  }

  // ————— Interne —————

  private async accept(id: string): Promise<void> {
    const me = this.me!
    const who = me.incoming[id]
    if (!who) return
    delete me.incoming[id]
    this.save()
    const other = this.env.PLAYERS.getByName(id)
    // L'autre a pu annuler sa demande entre-temps.
    if (await other.accepted(this.card())) me.friends[id] = (await other.peek()) ?? who
    this.save()
    this.push()
  }

  private save() {
    this.ctx.storage.kv.put('account', this.me!)
  }

  private online(except?: WebSocket) {
    return this.ctx.getWebSockets().some((w) => w !== except && w.readyState === WebSocket.OPEN)
  }

  private card(except?: WebSocket): Person {
    const { id, name, color, chips, room } = this.me!
    return { id, name, color, chips, room, online: this.online(except) }
  }

  private send(m: MeOut) {
    const s = JSON.stringify(m)
    for (const ws of this.ctx.getWebSockets())
      try {
        ws.send(s)
      } catch {
        // connexion en train de se fermer
      }
  }

  private push() {
    const m = this.me!
    const list = (o: Record<string, Person>) => Object.values(o).sort((a, b) => a.name.localeCompare(b.name, 'fr'))
    const me: MeView = {
      id: m.id,
      name: m.name,
      color: m.color,
      chips: m.chips,
      stats: m.stats,
      dailyReady: m.daily !== today(),
      friends: list(m.friends),
      incoming: list(m.incoming),
      outgoing: list(m.outgoing),
    }
    this.send({ t: 'me', me })
  }

  private async tellFriends(except?: WebSocket) {
    const card = this.card(except)
    await Promise.allSettled(
      Object.keys(this.me!.friends).map((id) => this.env.PLAYERS.getByName(id).friendChanged(card)),
    )
  }

  private async refresh() {
    const me = this.me!
    const fresh = await Promise.allSettled(Object.keys(me.friends).map((id) => this.env.PLAYERS.getByName(id).peek()))
    for (const r of fresh) if (r.status === 'fulfilled' && r.value && me.friends[r.value.id]) me.friends[r.value.id] = r.value
    this.save()
    this.push()
  }
}
