// Des duels complets contre le boss : score, vainqueur, badge de 72 h et pseudo doré.
// Lancer le serveur avec « --var BOSS:<code ami> », puis « BOSS_AUTH=<code ami>.<secret> node test/boss.sim.mjs ».
const HOST = process.env.HOST ?? 'localhost:8787'
const AUTH = process.env.BOSS_AUTH
const TABLES = Number(process.env.TABLES ?? 6)
const [BOSS] = AUTH.split('.')
const bad = []
const check = (ok, msg) => ok || bad.push(msg)
const post = async (path, auth, body) =>
  (await fetch(`http://${HOST}/api/${path}`, { method: 'POST', headers: { Authorization: auth ?? '' }, body: JSON.stringify(body ?? {}) })).json()
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

async function duel(i) {
  const a = await post('signup', '', { name: `Joueur ${i}`, color: '' })
  const auth = `${a.id}.${a.secret}`
  let me = null
  const home = new WebSocket(`ws://${HOST}/ws/me`, ['banco', auth])
  home.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === 'me') me = m.me }
  const { code } = await post('rooms', auth, { mode: 'duel' })
  const want = { [a.id]: 0, [BOSS]: 0 }
  const seen = new Set()
  let end = null
  let next = null
  const sit = (id, cred) => new Promise((ready) => {
    const ws = new WebSocket(`ws://${HOST}/ws/room/${code}`, ['banco', cred])
    let last = ''
    ws.onmessage = (e) => {
      const { t: kind, table: t } = JSON.parse(e.data)
      if (kind !== 'table') return
      ready(ws)
      const s = t.seats.find((x) => x.id === id)
      check(t.seats.every((x) => !!x.boss === (x.id === BOSS)), 'mauvais joueur en or')
      check(t.seats.every((x) => !x.boss || x.name === 'Le Grand Monarque'), 'le boss n’a pas son nom')
      if (t.seats.length < 2) return check(!t.match, 'match sans adversaire')
      if (end) return void (next ??= t.phase === 'bet' ? t.match : null)
      check(t.match?.first, 'pas de match ouvert')
      const step = JSON.stringify([t.round, t.phase, t.turn, s.hands, t.dealer.length])
      if (last !== step) {
        last = step
        if (t.phase === 'bet' && t.bank !== id && !s.bet) ws.send(JSON.stringify({ t: 'bet', amount: 10 }))
        if (t.phase === 'insurance' && s.hands.length && s.insurance === null) ws.send(JSON.stringify({ t: 'insure', yes: false }))
        if (t.turn?.seat === id) ws.send(JSON.stringify({ t: 'act', a: t.actions[Math.floor(Math.random() * t.actions.length)] }))
      }
      if (t.phase === 'payout' && !seen.has(t.round)) {
        seen.add(t.round)
        if (t.bankNet) want[t.bankNet > 0 ? t.bank : t.seats.find((x) => x.id !== t.bank).id]++
        check(JSON.stringify(Object.entries(want).sort()) === JSON.stringify(Object.entries(t.match.score).sort()), `score ${JSON.stringify([want, t.match.score])}`)
        const top = Object.entries(want).find(([, n]) => n === 3)?.[0] ?? null
        check(t.match.winner === top, `vainqueur ${t.match.winner} au lieu de ${top}`)
        if (top) end = top
      }
    }
  })
  const socks = [await sit(a.id, auth), await sit(BOSS, AUTH)]
  for (const w of socks) w.send(JSON.stringify({ t: 'turbo', on: true }))
  for (let k = 0; k < 450 && !next; k++) await wait(200)
  if (!end) return check(false, 'match jamais fini')
  check(next && !next.first && !next.winner && Object.values(next.score).every((n) => n === 0), 'la revanche ne repart pas de zéro')
  const hours = me.badge ? (me.badge - Date.now()) / 3600_000 : 0
  check(end === a.id ? hours > 71.9 && hours <= 72 : hours === 0, `badge de ${hours} h, vainqueur ${end}`)
  check(!me.boss, 'joueur pris pour le boss')
  socks.forEach((w) => w.send(JSON.stringify({ t: 'leave' })))
  home.close()
  return end === a.id ? 'joueur' : 'boss'
}
const ends = await Promise.all(Array.from({ length: TABLES }, (_, i) => duel(i)))
console.log('Vainqueurs :', ends.join(', '))
console.log(bad.length ? `ÉCHECS (${bad.length}) :\n${[...new Set(bad)].slice(0, 12).join('\n')}` : 'Tout est juste.')
process.exit(bad.length ? 1 : 0)
