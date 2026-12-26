// Un duel complet entre deux joueurs parrainés l'un par l'autre : banque alternée, comptes, parrainage.
// Lancer « npm run dev », puis « node test/duel.sim.mjs ».
const HOST = process.env.HOST ?? 'localhost:8787'
const ROUNDS = Number(process.env.ROUNDS ?? 7)
const bad = []
const check = (ok, msg) => ok || bad.push(msg)
const post = async (path, auth, body) =>
  (await fetch(`http://${HOST}/api/${path}`, { method: 'POST', headers: { Authorization: auth ?? '' }, body: JSON.stringify(body ?? {}) })).json()
const open = (path, auth) => new WebSocket(`ws://${HOST}/ws/${path}`, ['banco', auth])
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

async function join(name, invite) {
  const a = await post('signup', '', { name, color: '', invite })
  const p = { ...a, auth: `${a.id}.${a.secret}`, me: null, table: null, toasts: [] }
  p.home = open('me', p.auth)
  p.home.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === 'me') p.me = m.me; if (m.t === 'toast') p.toasts.push(m.text) }
  while (!p.me) await wait(20)
  return p
}
const a = await join('Hôte')
const b = await join('Filleul', a.id)
await wait(300)
check(b.sponsor === 'Hôte' && b.me.chips === 2500, `cadeau du filleul : ${b.me.chips}`)
check(a.me.referred === 1 && a.me.referrals === 0 && a.me.chips === 2000, 'prime versée trop tôt')
check(a.me.friends.some((f) => f.id === b.id) && b.me.friends.some((f) => f.id === a.id), 'parrain et filleul pas amis')

const { code } = await post('rooms', a.auth, { mode: 'duel' })
const banks = []
const seen = new Set()
let settled = 0
let bankTurns = 0
const total = { [a.id]: 2000, [b.id]: 2500 }
function sit(p) {
  p.ws = open(`room/${code}`, p.auth)
  let done = 0
  let acted = ''
  p.ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.t === 'toast') p.toasts.push(m.text)
    if (m.t !== 'table') return
    const t = (p.table = m.table)
    const s = t.seats.find((x) => x.id === p.id)
    const banker = t.bank === p.id
    const hidden = t.dealer.some((c) => c.hidden)
    if (['deal', 'insurance', 'play'].includes(t.phase) && t.dealer.length === 2)
      check(banker ? !hidden : hidden, `carte cachée : ${banker ? 'la banque ne la voit pas' : 'le joueur la voit'}`)
    if (t.phase === 'bet' && t.bank && done !== t.round && t.round <= ROUNDS) {
      done = t.round
      if (!banks[t.round]) banks[t.round] = t.bank
      // La banque ne doit pas pouvoir miser.
      p.ws.send(JSON.stringify({ t: 'bet', amount: 100 }))
    }
    if (t.phase === 'insurance' && s.hands.length && s.insurance === null) p.ws.send(JSON.stringify({ t: 'insure', yes: true }))
    if (t.turn?.seat === p.id) {
      const step = JSON.stringify([t.round, t.phase, t.turn.hand, s.hands, t.dealer.length])
      if (acted === step) return
      acted = step
      if (t.phase === 'bank') bankTurns++
      const pick = t.actions.includes('split') ? 'split' : t.actions[Math.floor(Math.random() * t.actions.length)]
      p.ws.send(JSON.stringify({ t: 'act', a: pick }))
    } else check(!t.actions.length, 'coups proposés hors de son tour')
    if (t.phase === 'payout' && !seen.has(t.round)) {
      seen.add(t.round)
      const x = t.seats.find((y) => y.id !== t.bank)
      const net = x.hands.reduce((n, h) => n + h.paid - h.bet, 0) + x.insurancePaid - (x.insurance ?? 0)
      check(t.bankNet === -net, `banque ${t.bankNet}, joueur ${net}`)
      total[x.id] += net
      total[t.bank] -= net
      settled++
    }
  }
}
sit(a)
await wait(300)
check(a.table.bank === null, 'banque donnée sans adversaire')
a.ws.send(JSON.stringify({ t: 'bet', amount: 100 }))
await wait(200)
check(a.toasts.some((x) => /Attends/.test(x)), 'mise acceptée sans adversaire')
sit(b)
a.ws.send(JSON.stringify({ t: 'turbo', on: true }))
await wait(100)
b.ws.send(JSON.stringify({ t: 'turbo', on: true }))
const t0 = Date.now()
while (settled < ROUNDS && Date.now() - t0 < 100_000) await wait(200)
await wait(3000)
check(settled === ROUNDS, `${settled} donnes au lieu de ${ROUNDS}`)
for (let i = 2; i <= ROUNDS; i++) check(banks[i] !== banks[i - 1], `banque non alternée à la donne ${i}`)
check(banks[1] === b.id, 'l’hôte doit jouer en premier')
check(b.me.stats.hands >= 5, `mains du filleul : ${b.me.stats.hands}`)
check(a.me.referrals === 1, 'parrainage non validé')
check(a.me.chips === total[a.id] + 1000, `hôte ${a.me.chips}, attendu ${total[a.id] + 1000}`)
check(b.me.chips === total[b.id], `filleul ${b.me.chips}, attendu ${total[b.id]}`)
check(a.toasts.filter((x) => /Parrainage de/.test(x)).length === 1, 'prime annoncée plusieurs fois')

// Départ de l'adversaire : une mise posée doit revenir.
const third = await post('signup', '', { name: 'Troisième', color: '' })
const full = await new Promise((r) => { const w = open(`room/${code}`, `${third.id}.${third.secret}`); w.onclose = (e) => r(e.code); setTimeout(() => r('rien'), 3000) })
check(full === 4004, `troisième joueur en duel : ${full}`)
b.ws.send(JSON.stringify({ t: 'leave' }))
await wait(600)
check(a.table.bank === null || a.table.phase !== 'bet', 'banque gardée après le départ')
console.log({ donnes: settled, toursDeBanque: bankTurns, soldes: [a.me.chips, b.me.chips], messages: a.toasts })
console.log(bad.length ? `ÉCHECS (${bad.length}) :\n${[...new Set(bad)].slice(0, 12).join('\n')}` : 'Tout est juste.')
process.exit(bad.length ? 1 : 0)
