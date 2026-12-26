// Cinq joueurs automatiques sur une vraie table, avec coupures réseau.
// Lancer « npm run dev », puis « node test/table.sim.mjs ».
const HOST = process.env.HOST ?? 'localhost:8787'
const SECONDS = Number(process.env.SECONDS ?? 45)
const bad = []
const check = (ok, msg) => ok || bad.push(msg)
const MULT = { pairs: [25, 12, 6], trio: [100, 40, 30, 10, 5] }
const RED = 'hd'
const ORDER = 'A23456789TJQK'
// Vérification indépendante des mises annexes, sans réutiliser le code du jeu.
const wantPairs = ([a, b]) => (a.r !== b.r ? 0 : a.s === b.s ? 25 : RED.includes(a.s) === RED.includes(b.s) ? 12 : 6)
const wantTrio = (c) => {
  const f = new Set(c.map((x) => x.s)).size === 1
  const k = new Set(c.map((x) => x.r)).size === 1
  const v = c.map((x) => ORDER.indexOf(x.r)).sort((x, y) => x - y).join()
  const st = v === '0,11,12' || Array.from({ length: 11 }, (_, i) => [i, i + 1, i + 2].join()).includes(v)
  return k ? (f ? 100 : 30) : st ? (f ? 40 : 10) : f ? 5 : 0
}
const seen = { sides: 0, sideWins: 0, rounds: new Set(), split: 0, double: 0, insurance: 0, blackjack: 0, drops: 0, skips: 0, shuffled: 0 }

const post = async (path, auth, body) => {
  const r = await fetch(`http://${HOST}/api/${path}`, { method: 'POST', headers: { Authorization: auth ?? '' }, body: JSON.stringify(body ?? {}) })
  return r.json()
}
const open = (path, auth) => new WebSocket(`ws://${HOST}/ws/${path}`, ['banco', auth])

async function bot(i, code) {
  const { id, secret } = await post('signup', '', { name: `Robot ${i}`, color: '#3b7ddd' })
  const auth = `${id}.${secret}`
  const b = { id, auth, purse: null, seat: null, ledger: 2000, settled: new Set(), stop: false }
  const me = open('me', auth)
  me.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === 'me') b.purse = m.me.chips }
  const connect = () => {
    const ws = open(`room/${b.code}`, auth)
    b.ws = ws
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.t === 'toast') check(/jetons|jeux sont faits/.test(m.text), `message inattendu : ${m.text}`)
      if (m.t !== 'table') return
      const t = m.table
      const s = t.seats.find((x) => x.id === id)
      if (!s) return
      b.seat = s
      seen.rounds.add(t.round)
      if (t.shuffled) seen.shuffled++
      const hidden = t.dealer.some((c) => c.hidden)
      check(!t.dealer.some((c) => c.hidden && (c.r || c.s)), 'carte cachée dévoilée')
      check(!['deal', 'insurance', 'play'].includes(t.phase) || t.dealer.length < 2 || hidden, `carte du croupier visible en ${t.phase}`)
      check(t.turn?.seat === id || !t.actions.length, 'coups proposés hors de son tour')
      const ids = [...t.dealer, ...t.seats.flatMap((x) => x.hands.flatMap((h) => h.cards))].map((c) => c.id)
      check(new Set(ids).size === ids.length, 'carte en double')
      if (t.phase === 'payout' && s.hands.length && !b.settled.has(t.round)) {
        b.settled.add(t.round)
        const stake = s.hands.reduce((a, h) => a + h.bet, 0) + (s.insurance ?? 0) + s.side.pairs + s.side.trio
        const back = s.hands.reduce((a, h) => a + h.paid, 0) + s.insurancePaid
          + (s.sideWin?.pairs ? s.side.pairs * (s.sideWin.pairs.mult + 1) : 0) + (s.sideWin?.trio ? s.side.trio * (s.sideWin.trio.mult + 1) : 0)
        if (s.side.pairs) {
          seen.sides++
          if (s.sideWin.pairs || s.sideWin.trio) seen.sideWins++
          check(MULT.pairs.concat(0).includes(s.sideWin.pairs?.mult ?? 0) && MULT.trio.concat(0).includes(s.sideWin.trio?.mult ?? 0), 'gain annexe inconnu')
          if (s.hands.length === 1) {
            const own = s.hands[0].cards.slice(0, 2)
            check((s.sideWin.pairs?.mult ?? 0) === wantPairs(own), 'paire mal jugée')
            check((s.sideWin.trio?.mult ?? 0) === wantTrio([...own, t.dealer[0]]), '21+3 mal jugé')
          }
        }
        b.ledger += back - stake
        check(b.ledger === s.chips, `solde ${s.chips} au lieu de ${b.ledger}`)
        if (s.hands.length > 1) seen.split++
        if (s.hands.some((h) => h.doubled)) seen.double++
        if (s.insurance) seen.insurance++
        if (s.hands.some((h) => h.outcome === 'blackjack')) seen.blackjack++
      }
      const say = (x) => setTimeout(() => ws.readyState === 1 && ws.send(JSON.stringify(x)), 20 + Math.random() * 60)
      if (t.phase === 'bet' && !s.bet && !s.skip && !b.stop && b.last !== t.round) {
        b.last = t.round
        if (Math.random() < 0.08) { seen.skips++; say({ t: 'skip' }) } else say({ t: 'bet', amount: 10, side: Math.random() < 0.6 ? { pairs: 10, trio: 20 } : undefined })
      }
      if (t.phase === 'insurance' && s.hands.length && s.insurance === null) say({ t: 'insure', yes: Math.random() < 0.5 })
      if (t.phase === 'play' && t.turn?.seat === id) {
        if (Math.random() < 0.03) {
          // Coupure en plein tour, retour juste après.
          seen.drops++
          ws.close()
          return setTimeout(connect, 300)
        }
        const a = t.actions.includes('split') ? 'split' : t.actions[Math.floor(Math.random() * t.actions.length)]
        if (a) { say({ t: 'act', a }); if (Math.random() < 0.2) say({ t: 'act', a: 'stand' }) }
      }
    }
  }
  b.join = (c) => { b.code = c; connect() }
  if (code) b.join(code)
  return b
}

const first = await bot(1)
const { code } = await post('rooms', first.auth)
first.join(code)
const bots = [first, ...(await Promise.all([2, 3, 4, 5].map((i) => bot(i, code))))]
await new Promise((r) => setTimeout(r, 1000))

// Une sixième personne doit être refusée proprement.
const sixth = await post('signup', '', { name: 'Sixième', color: '' })
const refused = await new Promise((r) => { const w = open(`room/${code}`, `${sixth.id}.${sixth.secret}`); w.onclose = (e) => r(e.code); setTimeout(() => r('aucune réponse'), 4000) })
check(refused === 4004, `sixième joueur : code ${refused}`)
const forged = await new Promise((r) => { const w = open('me', `${first.id}.AAAAAAAAAAAAAAAA`); w.onopen = () => r('ouvert'); w.onerror = () => r('refusé') })
check(forged === 'refusé', 'faux secret accepté')

await new Promise((r) => setTimeout(r, SECONDS * 1000))
bots.forEach((b) => (b.stop = true))
await new Promise((r) => setTimeout(r, 9000))
for (const b of bots) check(b.purse === b.seat.chips || b.seat.bet > 0, `compte ${b.purse}, table ${b.seat.chips}`)
console.log({ ...seen, rounds: seen.rounds.size, soldes: bots.map((b) => b.purse) })
console.log(bad.length ? `ÉCHECS (${bad.length}) :\n${[...new Set(bad)].slice(0, 12).join('\n')}` : 'Tout est juste.')
process.exit(bad.length ? 1 : 0)
