import { DurableObject } from 'cloudflare:workers'
import {
  BACKS,
  BADGE_TIME,
  BOSS_NAME,
  cleanCode,
  hasBadge,
  MIN_BET,
  SPONSOR_GIFT,
  SPONSOR_HANDS,
  START_CHIPS,
  type MeIn,
  type MeOut,
  type MeView,
  type Person,
  type PushSub,
  type Stats,
  WELCOME_GIFT,
} from '../shared/protocol'
import {
  dayOf, missionsFor, newQuiz, nextNudge, NUDGES_PER_DAY, QUIZ_AGAIN, QUIZ_GAIN, QUIZ_SIZE, questionBest, questionMoves, quizReady, WHEEL,
  type Delta, type NudgeState, type Question,
} from '../shared/rewards'
import { randomInt } from '../shared/engine'
import { PushGone, pushAllowed, sendPush } from './push'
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
  /** Jour du dernier tour de roue (s'appelait « bonus du jour » avant). */
  daily: string
  missions: { day: string; progress: Record<string, number>; claimed: string[] }
  quiz: { at: number; now: { list: Question[]; i: number; right: number } | null }
  subs: PushSub[]
  nudge: Omit<NudgeState, 'chips' | 'wheel' | 'quizAt'>
  /** Adresse du site, exigée par les services de notification. */
  origin: string
  room: string | null
  friends: Record<string, Person>
  incoming: Record<string, Person>
  outgoing: Record<string, Person>
  /** Derniers gains crédités, pour qu'un renvoi ne paie jamais deux fois. */
  paid: string[]
  /** Fin du badge gagné contre le boss. */
  badge?: number
  sponsor: string | null
  /** Le parrain a bien reçu sa prime. */
  sponsorPaid: boolean
  /** Mes filleuls ; vrai quand ils ont assez joué. */
  referrals: Record<string, boolean>
}

const today = () => dayOf(Date.now())
const fresh = () => ({
  missions: { day: '', progress: {}, claimed: [] },
  quiz: { at: 0, now: null },
  subs: [],
  nudge: { seen: Date.now(), last: 0, sentToday: 0, ignored: 0, brokeSent: false },
  origin: '',
})
const MAX_SUBS = 5

/** Un objet par joueur : son compte, ses jetons, ses amis et sa présence. */
export class Player extends DurableObject<Env> {
  private me: Account | null

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    const saved = ctx.storage.kv.get<Account>('account')
    // Les comptes plus anciens n'ont pas tous les champs.
    this.me = saved ? { ...fresh(), ...saved, sponsor: saved.sponsor ?? null, sponsorPaid: saved.sponsorPaid ?? false, referrals: saved.referrals ?? {} } : null
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  // ————— Appelé par le Worker et par les tables —————

  create(id: string, name: string, color: string, sponsor: Person | null = null, secret = randomCode(16)): string | null {
    if (this.me) return null
    this.me = {
      ...fresh(),
      id,
      secret,
      name,
      color,
      chips: START_CHIPS + (sponsor ? WELCOME_GIFT : 0),
      stats: { hands: 0, wins: 0, blackjacks: 0, best: 0 },
      daily: '',
      room: null,
      friends: sponsor ? { [sponsor.id]: sponsor } : {},
      incoming: {},
      outgoing: {},
      paid: [],
      sponsor: sponsor?.id ?? null,
      sponsorPaid: false,
      referrals: {},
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

  credit(key: string, amount: number, delta?: Delta): number {
    if (!this.me) return 0
    if (this.me.paid.includes(key)) return this.me.chips
    this.me.paid = [...this.me.paid, key].slice(-30)
    // En duel la banque peut perdre : le montant est alors négatif, sans jamais passer sous zéro.
    this.me.chips = Math.max(0, this.me.chips + amount)
    if (delta) {
      const s = this.me.stats
      s.hands += delta.hands
      s.wins += delta.wins
      s.blackjacks += delta.blackjacks
      s.best = Math.max(s.best, delta.net)
      this.progress(delta)
      if (delta.beatBoss) {
        this.me.badge = Date.now() + BADGE_TIME
        this.ctx.waitUntil(this.tellFriends())
      }
    }
    this.save()
    if (this.me.sponsor && !this.me.sponsorPaid && this.me.stats.hands >= SPONSOR_HANDS) this.ctx.waitUntil(this.thankSponsor())
    // La main s'est finie sans lui : il est peut-être à sec.
    if (delta && this.me.subs.length && !this.online()) this.ctx.waitUntil(this.plan())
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

  // ————— Roue, missions, défi —————

  /** Au changement de jour, ce qui était gagné mais pas encore pris est versé d'office. */
  private missionDay() {
    const me = this.me!
    const day = today()
    if (me.missions.day !== day) {
      if (me.missions.day)
        for (const m of missionsFor(me.id, me.missions.day))
          if ((me.missions.progress[m.id] ?? 0) >= m.goal && !me.missions.claimed.includes(m.id)) me.chips += m.gain
      me.missions = { day, progress: {}, claimed: [] }
      this.save()
    }
    return missionsFor(me.id, day)
  }

  private progress(delta: Delta) {
    const list = this.missionDay()
    const { progress } = this.me!.missions
    for (const m of list) {
      const before = progress[m.id] ?? 0
      progress[m.id] = Math.min(m.goal, before + m.count(delta))
      if (before < m.goal && progress[m.id] === m.goal) this.send({ t: 'toast', tone: 'ok', text: `Mission réussie : ${m.gain} jetons à récupérer` })
    }
  }

  // ————— Notifications —————

  private nudgeState = (): NudgeState => ({ ...this.me!.nudge, chips: this.me!.chips, wheel: this.me!.daily, quizAt: this.me!.quiz.at })

  /** Règle le réveil sur la prochaine notification utile, ou l'enlève s'il n'y en a pas. */
  private async plan() {
    if (!this.me?.subs.length) return this.ctx.storage.deleteAlarm()
    const next = nextNudge(this.nudgeState(), Date.now())
    if (next) await this.ctx.storage.setAlarm(next.at)
    else await this.ctx.storage.deleteAlarm()
  }

  private async visit() {
    Object.assign(this.me!.nudge, { seen: Date.now(), ignored: 0, brokeSent: false })
    this.save()
    await this.plan()
  }

  override async alarm(): Promise<void> {
    const me = this.me
    if (!me?.subs.length) return
    // Dans l'app, il voit déjà tout : la fermeture reprogrammera.
    if (this.online()) return
    const now = Date.now()
    const next = nextNudge(this.nudgeState(), now)
    if (!next || next.at > now + 60_000) return this.plan()
    const n = me.nudge
    n.sentToday = n.last && dayOf(n.last) === dayOf(now) ? Math.min(n.sentToday + 1, NUDGES_PER_DAY) : 1
    n.last = now
    n.ignored++
    if (next.kind === 'broke') n.brokeSent = true
    this.save()
    const text =
      next.kind === 'wheel'
        ? { title: 'Ta roue t’attend', body: `Un tour offert, jusqu’à ${Math.max(...WHEEL)} jetons.` }
        : me.daily !== today()
          ? { title: 'De quoi te refaire', body: 'La roue du jour te remet des jetons. Un tour et tu es de retour à la table.' }
          : { title: 'Un nouveau défi est prêt', body: `Cinq mains à deviner, jusqu’à ${QUIZ_SIZE * QUIZ_GAIN} jetons pour repartir.` }
    const vapid = await this.env.LOGINS.getByName('vapid').vapid()
    await Promise.all(
      me.subs.map((sub) =>
        sendPush(sub, text, vapid, me.origin).catch((e) => {
          if (e instanceof PushGone) me.subs = me.subs.filter((x) => x !== sub)
          else console.error('push', e)
        }),
      ),
    )
    this.save()
    await this.plan()
  }

  // ————— Parrainage —————

  /** Un nouveau joueur s'est inscrit avec mon code. */
  sponsored(friend: Person): void {
    if (!this.me || Object.keys(this.me.referrals).length >= 100) return
    this.me.referrals[friend.id] = false
    if (Object.keys(this.me.friends).length < MAX_FRIENDS) this.me.friends[friend.id] = friend
    this.save()
    this.push()
    this.send({ t: 'toast', text: `${friend.name} a rejoint Banco grâce à toi`, tone: 'ok' })
  }

  /** Un filleul a assez joué : on verse la prime, une seule fois. */
  referralDone(friend: Person): boolean {
    if (!this.me) return false
    if (this.me.referrals[friend.id] !== false) return true
    this.me.referrals[friend.id] = true
    const count = this.referralCount()
    const tier = BACKS.find((b) => b.need === count)
    const gift = SPONSOR_GIFT + (tier?.bonus ?? 0)
    this.me.chips += gift
    this.save()
    this.push()
    this.send({ t: 'toast', tone: 'ok', text: `Parrainage de ${friend.name} : +${gift} jetons${tier ? `, dos ${tier.label} débloqué` : ''}` })
    return true
  }

  private async thankSponsor(): Promise<void> {
    const me = this.me!
    if (await this.env.PLAYERS.getByName(me.sponsor!).referralDone(this.card())) {
      me.sponsorPaid = true
      this.save()
    }
  }

  private referralCount = () => Object.values(this.me!.referrals).filter(Boolean).length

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

  async fetch(req: Request): Promise<Response> {
    if (this.me) this.me.origin = new URL(req.url).origin
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server)
    const first = this.ctx.getWebSockets().length === 1
    this.push()
    this.ctx.waitUntil(Promise.all([this.refresh(), this.visit(), first ? this.tellFriends() : null]))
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
      case 'spin': {
        if (me.daily === today()) return say('Déjà tournée. Reviens demain !')
        const slot = randomInt(WHEEL.length)
        me.daily = today()
        me.chips += WHEEL[slot]!
        this.save()
        this.send({ t: 'spun', slot })
        return this.push()
      }
      case 'claim': {
        const mission = this.missionDay().find((x) => x.id === m.mission)
        const { progress, claimed } = me.missions
        if (!mission || claimed.includes(mission.id) || (progress[mission.id] ?? 0) < mission.goal) return
        claimed.push(mission.id)
        me.chips += mission.gain
        this.save()
        return this.push()
      }
      case 'quiz':
        if (me.quiz.now || !quizReady(Date.now(), me.chips, me.quiz.at)) return this.push()
        me.quiz.now = { list: newQuiz(), i: 0, right: 0 }
        this.save()
        return this.push()
      case 'answer': {
        const q = me.quiz.now
        if (!q) return
        const question = q.list[q.i]!
        if (!questionMoves(question).includes(m.a)) return
        const best = questionBest(question)
        if (m.a === best) q.right++
        q.i++
        let gain: number | null = null
        if (q.i === q.list.length) {
          // Au moins de quoi se rasseoir, même avec tout faux.
          gain = Math.max(1, q.right) * QUIZ_GAIN
          me.chips += gain
          me.quiz = { at: Date.now(), now: null }
        }
        this.save()
        this.send({ t: 'answered', right: m.a === best, best, gain })
        return this.push()
      }
      case 'push': {
        const { endpoint, p256dh, auth } = m.sub ?? {}
        if (![endpoint, p256dh, auth].every((x) => typeof x === 'string') || !pushAllowed(endpoint))
          return say('Ce navigateur ne permet pas les notifications.', 'error')
        me.subs = [...me.subs.filter((x) => x.endpoint !== endpoint), { endpoint, p256dh, auth }].slice(-MAX_SUBS)
        this.save()
        this.push()
        return this.plan()
      }
      case 'unpush':
        me.subs = me.subs.filter((x) => x.endpoint !== m.endpoint)
        this.save()
        this.push()
        return this.plan()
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
    if (this.online(ws) || !this.me) return
    this.me.nudge.seen = Date.now()
    this.save()
    await Promise.all([this.tellFriends(ws), this.plan()])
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

  /** Le boss joue avec les mêmes jetons et les mêmes gains : seuls son nom et son allure changent. */
  private honours = () => ({ ...(this.me!.id === this.env.BOSS && { name: BOSS_NAME, boss: true }), badge: hasBadge(this.me!) ? this.me!.badge : undefined })

  private card(except?: WebSocket): Person {
    const { id, name, color, chips, room } = this.me!
    return { id, name, color, chips, room, online: this.online(except), ...this.honours() }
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
    const missions = this.missionDay()
    const m = this.me!
    const q = m.quiz.now
    const ready = !!q || quizReady(Date.now(), m.chips, m.quiz.at)
    const list = (o: Record<string, Person>) => Object.values(o).sort((a, b) => a.name.localeCompare(b.name, 'fr'))
    const me: MeView = {
      id: m.id,
      name: m.name,
      color: m.color,
      chips: m.chips,
      stats: m.stats,
      ...this.honours(),
      wheelReady: m.daily !== today(),
      missions: missions.map(({ id, label, goal, gain }) => ({ id, label, goal, gain, done: m.missions.progress[id] ?? 0, claimed: m.missions.claimed.includes(id) })),
      quiz: {
        ready,
        at: !ready && m.chips < MIN_BET ? m.quiz.at + QUIZ_AGAIN : null,
        now: q && { i: q.i, right: q.right, cards: q.list[q.i]!.cards, up: q.list[q.i]!.up, moves: questionMoves(q.list[q.i]!) },
      },
      push: m.subs.length > 0,
      referred: Object.keys(m.referrals).length,
      referrals: this.referralCount(),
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
