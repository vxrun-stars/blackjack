import { describe, expect, it, vi } from 'vitest'
import { dayOf, missionsFor, newQuiz, nextNudge, parisTime, questionBest, questionMoves, quizReady, WHEEL, type NudgeState } from '../shared/rewards'
import { encrypt, newVapid, pushAllowed, sendPush, unb64 } from '../worker/push'

vi.mock('cloudflare:workers', () => ({ DurableObject: class { constructor(public ctx: unknown, public env: unknown) {} } }))
vi.stubGlobal('WebSocketRequestResponsePair', class {})

const at = (s: string) => Date.parse(s)
const H = 3600_000

describe('calendrier', () => {
  it('suit l’heure de Paris, été comme hiver', () => {
    expect(dayOf(at('2026-12-26T23:30:00Z'))).toBe('2026-12-27')
    expect(parisTime(at('2026-12-26T12:00:00Z'), 18, 30)).toBe(at('2026-12-26T17:30:00Z'))
    expect(parisTime(at('2026-07-10T12:00:00Z'), 18, 30)).toBe(at('2026-07-10T16:30:00Z'))
    // Passage à l'heure d'été dans la nuit du 28 au 29 mars 2026.
    expect(parisTime(at('2026-03-28T12:00:00Z'), 10, 0, 1)).toBe(at('2026-03-29T08:00:00Z'))
  })
})

describe('missions et défi', () => {
  it('propose trois missions stables dans la journée et variées ensuite', () => {
    const a = missionsFor('ABCDEFGH', '2026-12-26').map((m) => m.id)
    expect(missionsFor('ABCDEFGH', '2026-12-26').map((m) => m.id)).toEqual(a)
    expect(new Set(a).size).toBe(3)
    const seen = new Set(Array.from({ length: 60 }, (_, i) => missionsFor('ABCDEFGH', `2027-01-${i}`).map((m) => m.id)).flat())
    expect(seen.size).toBe(8)
  })
  it('pose des questions dont la bonne réponse est toujours proposée', () => {
    for (let i = 0; i < 300; i++) for (const q of newQuiz()) expect(questionMoves(q)).toContain(questionBest(q))
  })
  it('revient le lendemain, ou deux heures après si on est à sec', () => {
    const t = at('2026-12-26T12:00:00Z')
    expect(quizReady(t + 3 * H, 500, t)).toBe(false)
    expect(quizReady(t + 1 * H, 0, t)).toBe(false)
    expect(quizReady(t + 2 * H, 0, t)).toBe(true)
    expect(quizReady(t + 12 * H, 500, t)).toBe(true)
  })
})

describe('notifications', () => {
  const noon = at('2026-12-26T11:00:00Z') // 12 h à Paris
  const base: NudgeState = { chips: 500, wheel: '', quizAt: 0, seen: noon - 5 * H, last: 0, sentToday: 0, ignored: 0, brokeSent: false }
  it('rappelle la roue le soir, pas si elle est tournée', () => {
    expect(nextNudge(base, noon)).toEqual({ kind: 'wheel', at: at('2026-12-26T17:30:00Z') })
    expect(nextNudge({ ...base, wheel: '2026-12-26' }, noon)!.at).toBe(at('2026-12-27T17:30:00Z'))
  })
  it('ne poursuit pas quelqu’un qui vient de partir', () => {
    const evening = at('2026-12-26T18:00:00Z')
    expect(nextNudge({ ...base, seen: evening }, evening)!.at).toBeGreaterThanOrEqual(evening + 2 * H)
  })
  it('aide à se refaire dès que quelque chose est disponible', () => {
    expect(nextNudge({ ...base, chips: 0, seen: noon }, noon)).toEqual({ kind: 'broke', at: noon + 2 * H })
    expect(nextNudge({ ...base, chips: 0, seen: noon, wheel: '2026-12-26', quizAt: noon + H }, noon + H)).toEqual({ kind: 'broke', at: noon + 3 * H })
  })
  it('se tait la nuit et après trois rappels ignorés', () => {
    const late = at('2026-12-26T21:30:00Z')
    expect(nextNudge({ ...base, chips: 0, seen: late - 4 * H }, late)!.at).toBe(at('2026-12-27T09:00:00Z'))
    expect(nextNudge({ ...base, ignored: 3 }, noon)).toBeNull()
  })
  it('chiffre comme l’exemple officiel (RFC 8291)', async () => {
    const pub = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'
    const raw = unb64(pub)
    const url = (b: Uint8Array) => Buffer.from(b).toString('base64url')
    const alg = { name: 'ECDH', namedCurve: 'P-256' }
    const jwk = { kty: 'EC', crv: 'P-256', x: url(raw.slice(1, 33)), y: url(raw.slice(33)), d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' }
    const pair = {
      publicKey: await crypto.subtle.importKey('raw', raw, alg, true, []),
      privateKey: await crypto.subtle.importKey('jwk', jwk, alg, true, ['deriveBits']),
    } as CryptoKeyPair
    const sub = { endpoint: '', auth: 'BTBZMqHH6r4Tts7J_aSIgg', p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4' }
    const out = await encrypt(sub, 'When I grow up, I want to be a watermelon', { salt: unb64('DGv6ra1nlYgDCS1FRnbzlw'), pair })
    expect(url(out)).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN')
  })
  it('n’écrit qu’aux services des navigateurs', () => {
    expect(pushAllowed('https://web.push.apple.com/abc')).toBe(true)
    expect(pushAllowed('https://fcm.googleapis.com/fcm/send/abc')).toBe(true)
    for (const bad of ['http://fcm.googleapis.com/a', 'https://evil.com/fcm.googleapis.com', 'https://push.apple.com.evil.com/a', 'https://127.0.0.1/a', 'x']) expect(pushAllowed(bad)).toBe(false)
  })
})

/** Un vrai joueur, avec un stockage et une horloge simulés. */
async function newPlayer(start: string) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(at(start))
  const { Player } = await import('../worker/player')
  const kv = new Map<string, unknown>()
  const sent: { t: string; [k: string]: unknown }[] = []
  let alarm: number | null = null
  let sockets: unknown[] = []
  const ws = { readyState: 1, send: (s: string) => sent.push(JSON.parse(s)) }
  vi.stubGlobal('WebSocket', { OPEN: 1 })
  const vapid = await newVapid()
  const ctx = {
    storage: {
      kv: { get: (k: string) => structuredClone(kv.get(k)), put: (k: string, v: unknown) => void kv.set(k, structuredClone(v)) },
      setAlarm: async (t: number) => void (alarm = t), deleteAlarm: async () => void (alarm = null),
    },
    getWebSockets: () => sockets, setWebSocketAutoResponse() {}, waitUntil() {},
  }
  const p = new Player(ctx as never, { LOGINS: { getByName: () => ({ vapid: async () => vapid }) }, PLAYERS: {} } as never)
  p.create('ABCDEFGH', 'Test', '')
  sockets = [ws]
  const say = (m: object) => p.webSocketMessage(ws as never, JSON.stringify(m))
  const me = async () => {
    await say({ t: 'claim', mission: '' })
    p.credit(`lire-${Math.random()}`, 0)
    return sent.filter((m) => m.t === 'me').at(-1)!.me as import('../shared/protocol').MeView
  }
  return { p, say, me, sent, get alarm() { return alarm }, leave: async () => { sockets = []; await p.webSocketClose(ws as never) }, back: () => (sockets = [ws]) }
}
const none = { hands: 0, wins: 0, blackjacks: 0, net: 0 }

describe('compte du joueur', () => {
  it('donne un seul tour de roue par jour, et rien d’autre à zéro', async () => {
    const x = await newPlayer('2026-12-26T11:00:00Z')
    x.p.debit(2000)
    expect((await x.me()).chips).toBe(0)
    await x.say({ t: 'refill' })
    await x.say({ t: 'daily' })
    expect((await x.me()).chips).toBe(0)
    await x.say({ t: 'spin' })
    await x.say({ t: 'spin' })
    const spun = x.sent.filter((m) => m.t === 'spun')
    expect(spun).toHaveLength(1)
    expect((await x.me()).chips).toBe(WHEEL[spun[0]!.slot as number])
    vi.setSystemTime(at('2026-12-26T23:01:00Z'))
    expect((await x.me()).wheelReady).toBe(true)
  })
  it('paie chaque mission une fois, et verse le lendemain celles qu’on a oubliées', async () => {
    const x = await newPlayer('2026-12-26T11:00:00Z')
    const list = (await x.me()).missions
    await x.say({ t: 'claim', mission: list[0]!.id })
    expect((await x.me()).chips).toBe(2000)
    x.p.credit('donne', 0, { ...none, hands: 30, wins: 10, blackjacks: 1, doubles: 1, sides: 1, friend: true })
    x.p.credit('donne', 0, { ...none, hands: 30 })
    await x.say({ t: 'claim', mission: list[0]!.id })
    await x.say({ t: 'claim', mission: list[0]!.id })
    expect((await x.me()).chips).toBe(2000 + list[0]!.gain)
    vi.setSystemTime(at('2026-12-27T11:00:00Z'))
    const next = await x.me()
    expect(next.chips).toBe(2000 + list.reduce((n, m) => n + m.gain, 0))
    expect(next.missions.every((m) => m.done === 0 && !m.claimed)).toBe(true)
  })
  it('laisse se refaire avec le défi, sans montrer la réponse', async () => {
    const x = await newPlayer('2026-12-26T11:00:00Z')
    x.p.debit(2000)
    const round = async () => {
      await x.say({ t: 'quiz' })
      for (let i = 0; i < 5; i++) {
        const q = (await x.me()).quiz.now!
        expect(Object.keys(q).sort()).toEqual(['cards', 'i', 'moves', 'right', 'up'])
        await x.say({ t: 'answer', a: questionBest(q) })
      }
    }
    await round()
    expect((await x.me()).chips).toBe(500)
    await x.say({ t: 'quiz' })
    expect((await x.me()).quiz.now).toBeNull()
    x.p.debit(500)
    vi.setSystemTime(at('2026-12-26T13:01:00Z'))
    await round()
    expect((await x.me()).chips).toBe(500)
  })
  it('envoie peu de notifications, puis se tait', async () => {
    const x = await newPlayer('2026-12-26T11:00:00Z')
    const ua = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
    const p256dh = Buffer.from((await crypto.subtle.exportKey('raw', ua.publicKey)) as ArrayBuffer).toString('base64url')
    const calls: { at: number; init: RequestInit }[] = []
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => (calls.push({ at: Date.now(), init }), new Response(null, { status: 201 })))
    await x.say({ t: 'push', sub: { endpoint: 'https://evil.com/a', p256dh, auth: 'BTBZMqHH6r4Tts7J_aSIgg' } })
    expect(x.alarm).toBeNull()
    await x.say({ t: 'push', sub: { endpoint: 'https://web.push.apple.com/a', p256dh, auth: 'BTBZMqHH6r4Tts7J_aSIgg' } })
    ;(x.p as unknown as { me: { origin: string } }).me.origin = 'https://exemple.fr'
    x.p.debit(2000)
    await x.leave()
    for (let i = 0; i < 12 && x.alarm; i++) {
      vi.setSystemTime(x.alarm)
      await x.p.alarm()
    }
    expect(calls).toHaveLength(3)
    expect(x.alarm).toBeNull()
    for (const c of calls) {
      const hour = Number(new Date(c.at).toLocaleString('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit' }))
      expect(hour >= 10 && hour < 21).toBe(true)
      expect((c.init.headers as Record<string, string>).Authorization).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/)
    }
  })
  it('oublie un appareil désabonné', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 410 }))
    const ua = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
    const p256dh = Buffer.from((await crypto.subtle.exportKey('raw', ua.publicKey)) as ArrayBuffer).toString('base64url')
    await expect(sendPush({ endpoint: 'https://web.push.apple.com/a', p256dh, auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, { title: '', body: '' }, await newVapid(), 'https://exemple.fr')).rejects.toThrow()
  })
})
