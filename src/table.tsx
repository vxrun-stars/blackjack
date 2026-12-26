import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { PAIRS_PAY, total, TRIO_PAY, type Action, type Card, type SideWin } from '../shared/engine'
import {
  CHIPS, duelMax, MAX_BET, MAX_SEATS, MAX_SIDE, MIN_BET, REACTIONS,
  type CardView, type HandView, type SeatView, type Side, type TableView,
} from '../shared/protocol'
import { BossEvent, loadScene, Name, Score, type BossScene } from './boss'
import { Chip, forgetPlaces, PlayingCard, setChipOrigin, Stack, toChips } from './cards'
import { burst, flyChips } from './fx'
import { buzz, hushEntrance, play } from './sound'
import { act, leaveRoom, set, setPrefs, share, tell, useStore } from './store'
import { Avatar, BotIcon, Button, ChipDot, Count, fmt, Icon, Sheet } from './ui'

type Spot = 'main' | keyof Side
type Draft = Record<Spot, number[]>

const sumChips = (c: number[]) => c.reduce((a, b) => a + b, 0)
const sideWon = (s: SeatView) =>
  (s.sideWin?.pairs ? s.side.pairs * (s.sideWin.pairs.mult + 1) : 0) + (s.sideWin?.trio ? s.side.trio * (s.sideWin.trio.mult + 1) : 0)
const stakeOf = (s: SeatView) => s.hands.reduce((a, h) => a + h.bet, 0) + (s.insurance ?? 0) + s.side.pairs + s.side.trio
const backOf = (s: SeatView) => s.hands.reduce((a, h) => a + h.paid, 0) + s.insurancePaid + sideWon(s)
const visible = (cards: CardView[]) => cards.filter((c): c is Card => !('hidden' in c))
const signed = (n: number) => (n > 0 ? `+${fmt(n)}` : n < 0 ? `−${fmt(-n)}` : '0')

function Total({ cards }: { cards: Card[] }) {
  if (!cards.length) return null
  const { value, soft } = total(cards)
  const text = soft && value < 21 ? `${value - 10}/${value}` : String(value)
  // La clé change avec la valeur : le total « saute » à chaque nouvelle carte.
  return <span class="total num"><i key={text}>{text}</i></span>
}

function Timer({ table, at }: { table: TableView; at: number }) {
  if (table.left === null) return null
  // Une clé par échéance : la jauge ne repart que si le délai change vraiment.
  const key = Math.round((at + table.left) / 900)
  return (
    <div class="timer" key={key} aria-hidden="true">
      <i style={{ animationDuration: `${table.span}ms`, animationDelay: `${table.left - table.span}ms` }} />
    </div>
  )
}

/** Une main et son total accroché au bord des cartes. `tone` colore le contour en fin de donne. */
function Hand({ cards, tone = '', active, note }: { cards: CardView[]; tone?: string; active?: boolean; note?: ComponentChildren }) {
  const closed = cards.some((c) => 'hidden' in c)
  return (
    <div class={`hand ${active ? 'active' : ''} ${tone} ${closed ? 'closed' : ''}`} style={{ '--k': cards.length }}>
      <div class="cards">{cards.map((c) => <PlayingCard key={c.id} card={c} />)}</div>
      <Total cards={visible(cards)} />
      {note}
    </div>
  )
}
const toneOf = (h: HandView) =>
  h.outcome === 'win' ? 'win' : h.outcome === 'blackjack' ? 'win bj' : h.outcome === 'push' ? 'push' : h.outcome ? 'lose' : total(h.cards).value > 21 ? 'lose' : ''

const PlayerHands = ({ s, t, big }: { s: SeatView; t: TableView; big: boolean }) => (
  <>
    {s.hands.map((h, i) => (
      <Hand key={i} cards={h.cards} tone={toneOf(h)} active={big && t.turn?.seat === s.id && t.phase === 'play' && s.hands.length > 1 && t.turn.hand === i}
        note={s.hands.length > 1 && <small class="mini-bet num">{fmt(h.bet)}</small>} />
    ))}
  </>
)

function Bubble({ id }: { id: string }) {
  const { chat, reactions, chatOpen } = useStore()
  const last = chat.findLast((l) => l.id === id)
  const [shown, setShown] = useState<number | null>(null)
  const seen = useRef(last?.n)
  useEffect(() => {
    if (!last || last.n === seen.current) return
    seen.current = last.n
    if (Date.now() - last.at > 10_000) return
    setShown(last.n)
    const t = setTimeout(() => setShown(null), 3800)
    return () => clearTimeout(t)
  }, [last?.n])
  return (
    <>
      {!chatOpen && last && shown === last.n && <div class="bubble" key={last.n}>{last.text}</div>}
      {reactions.filter((r) => r.id === id).map((r) => <span class="float" key={r.n}>{r.e}</span>)}
    </>
  )
}

function OtherSeat({ s, table, at }: { s: SeatView; table: TableView; at: number }) {
  const active = table.turn?.seat === s.id
  const outcome = s.hands.length === 1 ? s.hands[0]!.outcome : null
  const net = backOf(s) - stakeOf(s)
  const note = !s.connected ? 'Reconnexion…'
    : table.phase === 'payout' && s.hands.length ? (net ? signed(net) : 'Égalité')
    : s.bet ? fmt(stakeOf(s) || s.bet) : table.phase === 'bet' ? (s.skip ? 'Passe' : 'Réfléchit') : 'Attend'
  return (
    <div class={`seat ${active ? 'active' : ''} ${s.connected ? '' : 'off'}`}>
      <div class="seat-hands">
        {s.hands.map((h, i) => (
          <div key={i} class={`cards mini ${h.outcome ?? ''} ${active && table.turn!.hand === i ? 'on' : ''}`}>
            {h.cards.map((c) => <PlayingCard key={c.id} card={c} />)}
            <Total cards={h.cards} />
          </div>
        ))}
      </div>
      <div class="seat-who"><Avatar p={s} size={38} />{active && <Timer table={table} at={at} />}</div>
      <b><Name p={s} /></b>
      <small class={table.phase === 'payout' && net > 0 ? 'up' : outcome === 'lose' || outcome === 'bust' ? 'down' : ''}>
        {!!s.bet && table.phase !== 'payout' && s.connected && <ChipDot />}{note}
      </small>
      <Bubble id={s.id} />
    </div>
  )
}

function status(t: TableView, me: SeatView): string {
  const inRound = me.hands.length > 0
  const banker = t.bank === me.id
  const other = t.seats.find((s) => s.id !== me.id)?.name ?? 'Ton ami'
  switch (t.phase) {
    case 'bet':
      if (t.mode === 'duel' && !t.bank) return 'On attend ton ami'
      if (banker) return `Tu tiens la banque, ${other} mise`
      if (me.bet) return 'On attend les autres'
      if (me.skip) return 'Tu regardes cette donne'
      return 'Fais ta mise'
    case 'deal':
      return t.shuffled ? 'On mélange un nouveau sabot' : 'On distribue'
    case 'insurance':
      return inRound && me.insurance === null ? 'Souhaites-tu une assurance ?' : 'Assurance en cours'
    case 'play':
      if (t.turn?.seat === me.id) return me.hands.length > 1 ? `À toi, main ${t.turn.hand + 1}` : 'À toi de jouer'
      return `${t.seats.find((s) => s.id === t.turn?.seat)?.name ?? '…'} joue`
    case 'bank':
      return banker ? 'À toi : tirer ou rester ?' : `${other} tient la banque`
    case 'dealer':
      return t.bank ? 'On compte' : 'Au croupier'
    case 'payout':
      return !inRound && !banker ? 'Prochaine donne dans un instant' : t.bank ? 'La banque change de mains' : 'Donne terminée'
  }
}

/** Résultat de la donne pour moi, que je joue ou que je tienne la banque. */
function netOf(t: TableView, me: SeatView): number | null {
  if (t.phase !== 'payout') return null
  if (t.bank === me.id) return t.bankNet
  return me.hands.length ? backOf(me) - stakeOf(me) : null
}

function InviteBody({ code, duel }: { code: string; duel: boolean }) {
  const { me, table } = useStore()
  const [sent, setSent] = useState<string[]>([])
  const here = new Set(table?.seats.map((s) => s.id))
  const friends = me?.friends.filter((f) => f.online && !here.has(f.id)) ?? []
  const text = duel ? `Je te défie au blackjack sur Banco. Code de la table : ${code}` : `Rejoins ma table sur Banco avec le code ${code}`
  return (
    <>
      <p class="bigcode" aria-label={`Code ${[...code].join(' ')}`}>{[...code].map((c, i) => <span key={i}>{c}</span>)}</p>
      <Button class="big hot" onClick={() => share(text, `${location.origin}/t/${code}`)}>
        <Icon name="share" size={20} /> Partager le code
      </Button>
      {!!friends.length && (
        <ul class="list">
          {friends.map((f) => (
            <li key={f.id}>
              <Avatar p={f} dot />
              <span><b>{f.name}</b><small>{f.room ? 'À une autre table' : 'Dans l’app'}</small></span>
              <Button class="small" disabled={sent.includes(f.id)} onClick={() => tell({ t: 'invite', id: f.id, room: code }) && setSent([...sent, f.id])}>
                {sent.includes(f.id) ? 'Invité' : 'Inviter'}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

const Pays = ({ title, hint, rows }: { title: string; hint: string; rows: { name: string; pay: string }[] }) => (
  <section>
    <h3>{title}</h3>
    <p class="muted">{hint}</p>
    <dl class="pays">{rows.map((r) => <div key={r.name}><dt>{r.name}</dt><dd class="num">{r.pay}</dd></div>)}</dl>
  </section>
)
const payRows = (wins: SideWin[]) => wins.map((w) => ({ name: w.name, pay: `${w.mult} pour 1` }))

function ChatSheet({ onClose }: { onClose: () => void }) {
  const { chat, me, table } = useStore()
  const [text, setText] = useState('')
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    list.current!.scrollTop = list.current!.scrollHeight
  }, [chat.length])
  // Sur iPhone le clavier recouvre la page sans la redimensionner.
  useEffect(() => {
    const v = window.visualViewport
    if (!v) return
    const fit = () => document.documentElement.style.setProperty('--kb', `${Math.max(0, innerHeight - v.height - v.offsetTop)}px`)
    fit()
    v.addEventListener('resize', fit)
    v.addEventListener('scroll', fit)
    return () => {
      v.removeEventListener('resize', fit)
      v.removeEventListener('scroll', fit)
      document.documentElement.style.removeProperty('--kb')
    }
  }, [])
  return (
    <Sheet title="Discussion" class="chat" onClose={onClose}>
      <div class="chat-list" ref={list} role="log">
        {chat.map((l, i) => {
          if (!l.id) return <p class="note" key={l.n}>{l.text}</p>
          const mine = l.id === me?.id
          const head = !mine && chat[i - 1]?.id !== l.id
          return (
            <div key={l.n} class={`line ${mine ? 'mine' : ''}`}>
              {head && <small style={{ '--c': l.color }}><Name p={table?.seats.find((s) => s.id === l.id) ?? l} /></small>}
              <p>{l.text}</p>
            </div>
          )
        })}
      </div>
      <div class="reacts">
        {REACTIONS.map((e) => <button key={e} type="button" aria-label={`Réagir ${e}`} onClick={() => act({ t: 'react', e }) && onClose()}>{e}</button>)}
      </div>
      <form class="compose" onSubmit={(e) => { e.preventDefault(); if (text.trim() && act({ t: 'chat', text })) setText('') }}>
        <input value={text} maxLength={200} placeholder="Message" aria-label="Message" enterkeyhint="send" autocomplete="off" onInput={(e) => setText(e.currentTarget.value)} />
        <button type="submit" class="round solid" aria-label="Envoyer" disabled={!text.trim()}><Icon name="send" size={20} /></button>
      </form>
    </Sheet>
  )
}

const ACTIONS: { a: Action; label: string; key: string; icon: 'hit' | 'stand' | 'split' | 'double' }[] = [
  { a: 'hit', label: 'Tirer', key: 't', icon: 'hit' },
  { a: 'stand', label: 'Rester', key: 'r', icon: 'stand' },
  { a: 'split', label: 'Séparer', key: 's', icon: 'split' },
  { a: 'double', label: 'Doubler', key: 'd', icon: 'double' },
]
const SPOTS: { id: Spot; label: string }[] = [
  { id: 'pairs', label: 'Paires' },
  { id: 'main', label: 'Mise' },
  { id: 'trio', label: '21+3' },
]
const EMPTY: Draft = { main: [], pairs: [], trio: [] }

/** Le ruban imprimé au milieu du tapis. */
const Ribbon = ({ duel, boss }: { duel: boolean; boss: boolean }) => (
  <svg class="print" viewBox="0 0 360 104" aria-hidden="true">
    <path id="r1" d="M60 27Q180 45 300 27" /><path id="r2" d="M36 55Q180 82 324 55" /><path id="r3" d="M90 91Q180 104 270 91" />
    <path class="edge" d="M44 11Q180 34 316 11V38M44 11V38M26 36Q180 66 334 36V66Q180 96 26 66zM26 42L4 32 13 47 4 61 26 65M334 42L356 32 347 47 356 61 334 65" />
    <text class="p1"><textPath href="#r1" startOffset="50%" text-anchor="middle">BLACKJACK PAIE 3 POUR 2</textPath></text>
    <text class="p2"><textPath href="#r2" startOffset="50%" text-anchor="middle">{boss ? 'DUEL CONTRE LE BOSS' : duel ? 'LA BANQUE TOURNE' : 'LE CROUPIER RESTE À 17'}</textPath></text>
    <text class="p1"><textPath href="#r3" startOffset="50%" text-anchor="middle">ASSURANCE 2 POUR 1</textPath></text>
  </svg>
)

/** Les mises en cours, et le verdict des mises annexes dès que les cartes sont là. */
function Stakes({ s }: { s: SeatView }) {
  const main = s.hands.reduce((a, h) => a + h.bet, 0) || s.bet
  const tag = (id: keyof Side, label: string) => {
    if (!s.side[id]) return null
    const w = s.sideWin?.[id]
    return (
      <span class={`stake ${s.sideWin ? (w ? 'won' : 'lost') : ''}`} key={id}>
        {w ? <><b>{w.name}</b><em class="num">+{fmt(s.side[id] * w.mult)}</em></> : <>{label} <b class="num">{fmt(s.side[id])}</b></>}
      </span>
    )
  }
  return (
    <div class="stakes">
      {tag('pairs', 'Paires')}
      {!!main && s.hands.length < 2 && <span class="stake main"><ChipDot /><b class="num">{fmt(main)}</b></span>}
      {tag('trio', '21+3')}
    </div>
  )
}

export function Table() {
  const s = useStore()
  const live = s.table
  const [view, setView] = useState<TableView | null>(live)
  const [sweep, setSweep] = useState(false)
  const [draft, setDraft] = useState<Draft>({ ...EMPTY, main: [100] })
  const [spot, setSpot] = useState<Spot>('main')
  const [sheet, setSheet] = useState<'invite' | 'leave' | 'pays' | null>(null)
  /** Coup envoyé, en attente de la réponse de la table : évite le double appui. */
  const [sent, setSent] = useState<TableView | null>(null)
  const latest = useRef(live)
  latest.current = live
  const sweeping = useRef(0)
  const purse = useRef<HTMLSpanElement>(null)
  const facing = useRef<HTMLElement>(null)
  const mine = useRef<HTMLElement>(null)

  // En fin de donne, on laisse ramasser les cartes avant de vider le tapis.
  useLayoutEffect(() => {
    if (!live) return setView(null)
    if (sweeping.current) return
    if (view?.dealer.length && live.round !== view.round) {
      setSweep(true)
      play('sweep')
      sweeping.current = window.setTimeout(() => {
        sweeping.current = 0
        forgetPlaces()
        setSweep(false)
        setView(latest.current)
      }, 280)
      return
    }
    setView(live)
  }, [live])
  useEffect(() => () => clearTimeout(sweeping.current), [])

  const t = view
  const me = t?.seats.find((x) => x.id === s.me?.id)
  const banker = !!t && !!me && t.bank === me.id
  const myTurn = !!t && !!me && t.turn?.seat === me.id && (t.phase === 'play' || t.phase === 'bank')
  const multi = (t?.seats.length ?? 0) > 1
  const net = t && me ? netOf(t, me) : null

  useEffect(() => {
    if (myTurn && multi) {
      play('turn')
      buzz(20)
    }
  }, [myTurn])
  useEffect(() => void (t?.phase === 'deal' && t.shuffled && t.round > 1 && play('shuffle')), [t?.phase])
  useEffect(() => {
    if (net === null || !me) return
    if (me.hands.some((h) => h.outcome === 'blackjack')) {
      play('blackjack')
      buzz([20, 50, 20, 50, 40])
      burst(mine.current)
    } else if (net > 0) {
      play('win')
      buzz([15, 40, 25])
    } else if (net < 0) play('lose')
    if (net > 0) flyChips(facing.current, purse.current, Math.min(12, 4 + Math.ceil(net / 100)))
    if (net < 0) flyChips(mine.current, facing.current, Math.min(8, 3 + Math.ceil(-net / 200)))
  }, [net === null, t?.round])
  // Une mise annexe gagnante se fête tout de suite.
  const sideGain = me ? sideWon(me) : 0
  useEffect(() => {
    if (!sideGain || !me || t?.phase === 'payout') return
    play('win')
    buzz([15, 40, 25])
    flyChips(mine.current, purse.current, 8)
    if ((me.sideWin?.pairs?.mult ?? 0) >= 25 || (me.sideWin?.trio?.mult ?? 0) >= 30) burst(mine.current)
  }, [sideGain > 0])

  // Contre le boss : la grande entrée au premier match, puis la fin, une fois la dernière donne lue.
  const [scene, setScene] = useState<BossScene | null>(null)
  useEffect(() => {
    if (t?.mode === 'duel') loadScene()
    return hushEntrance
  }, [t?.mode])
  const match = t?.match
  const stage = (kind: BossScene['kind']) => {
    const nameOf = (id: string) => t!.seats.find((x) => x.id === id)?.name ?? ''
    const isBoss = me!.id === match!.boss
    const [a, b] = [match!.score[me!.id], match!.score[isBoss ? match!.foe : match!.boss]]
    setScene({ kind, boss: isBoss, bossName: nameOf(match!.boss), foeName: nameOf(match!.foe), score: `${a} à ${b}` })
  }
  useEffect(() => {
    if (!match?.first || !me || t?.phase !== 'bet' || sessionStorage.getItem('banco.match') === String(match.id)) return
    sessionStorage.setItem('banco.match', String(match.id))
    if (Object.values(match.score).every((n) => !n)) stage('intro')
  }, [match?.id])
  useEffect(() => {
    if (!match?.winner || !me) return
    const timer = setTimeout(() => stage(match.winner === me.id ? 'won' : 'lost'), 1500)
    return () => clearTimeout(timer)
  }, [match?.winner])
  // La partie n'attend pas : dès que c'est à moi, la scène s'efface.
  useEffect(() => {
    if (scene && (myTurn || t?.phase === 'insurance' || (scene.kind === 'intro' && t?.phase !== 'bet'))) setScene(null)
  }, [myTurn, t?.phase])

  const canAct = (a: Action) => myTurn && !sweep && sent !== live && t.actions.includes(a)
  const doAct = (a: Action) => {
    if (!canAct(a) || !act({ t: 'act', a })) return
    play(a === 'double' || a === 'split' ? 'chip' : 'tap')
    buzz(8)
    setSent(live)
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || (e.target as Element).closest('input,[role=dialog]')) return
      const m = ACTIONS.find((x) => x.key === e.key.toLowerCase())
      if (m) doAct(m.a)
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  })

  const openChat = (chatOpen: boolean) => set({ chatOpen, unread: 0 })

  const chips = me?.chips ?? 0
  const bankSeat = t?.seats.find((x) => x.id === t.bank)
  const cap = Math.min(MAX_BET, bankSeat && !banker ? duelMax(bankSeat.chips) : MAX_BET)
  const amounts = { main: sumChips(draft.main), pairs: sumChips(draft.pairs), trio: sumChips(draft.trio) }
  const all = amounts.main + amounts.pairs + amounts.trio
  const canBet = !!t && !!me && !banker && !me.bet && !me.skip && !sweep && (t.mode === 'bot' || !!t.bank)
  const betting = canBet && t.phase === 'bet'
  /** Seul face au bot, on peut relancer sans attendre que le tapis soit vide. */
  const again = !!t && t.phase === 'payout' && !multi && t.mode === 'bot' && !sweep
  const room = (id: Spot) => Math.max(0, Math.min(id === 'main' ? cap : MAX_SIDE, chips - all + amounts[id]))
  const setAmount = (id: Spot, n: number) => setDraft({ ...draft, [id]: toChips(Math.max(0, Math.floor(Math.min(n, room(id)) / MIN_BET) * MIN_BET)) })

  const bar = (
    <header class="table-bar">
      <button type="button" class="round glass" aria-label="Quitter la table" onClick={() => (me?.bet || (banker && t?.phase !== 'bet') ? setSheet('leave') : leaveRoom())}><Icon name="back" /></button>
      <span class="balance purse glass" ref={purse}><ChipDot /><Count value={betting ? Math.max(0, chips - all) : chips} /></span>
      <span class="bar-end">
        <button type="button" class="round glass" aria-label="Inviter" onClick={() => setSheet('invite')}><Icon name="share" size={20} /></button>
        <button type="button" class="round glass" aria-label={`Discussion${s.unread ? `, ${s.unread} non lus` : ''}`} onClick={() => openChat(true)}>
          <Icon name="chat" />{!!s.unread && <b class="badge">{s.unread}</b>}
        </button>
      </span>
    </header>
  )
  const back = s.me && s.prefs.back
  if (!t || !me)
    return <div class="table" data-felt={s.prefs.felt} data-back={back}>{bar}<p class="wait">On t’installe à la table…</p></div>

  const others = t.seats.filter((x) => x.id !== me.id)
  const rival = t.mode === 'duel' ? others[0] : undefined
  const busy = !!others.length && !rival
  const alone = t.mode === 'duel' && !rival && t.phase === 'bet'
  const reveal = t.phase === 'payout'
  const bankTone = !reveal ? '' : total(visible(t.dealer)).value > 21 ? 'lose' : t.bankNet && banker ? (t.bankNet > 0 ? 'win' : 'lose') : ''

  const place = () => {
    if (!amounts.main) return
    if (!act({ t: 'bet', amount: amounts.main, side: { pairs: amounts.pairs, trio: amounts.trio } })) return
    play('chip')
    buzz(10)
  }
  const add = (v: number, el: Element) => {
    if (v > room(spot) - amounts[spot]) return
    setChipOrigin(el)
    setDraft({ ...draft, [spot]: [...draft[spot], v] })
    play('chip')
    buzz(6)
  }

  const bankHand = !!t.dealer.length && <Hand cards={t.dealer} tone={bankTone} />
  const broke = betting && chips < MIN_BET
  const insuring = t.phase === 'insurance' && !!me.hands.length && me.insurance === null
  const biddable = (betting || again) && amounts.main >= MIN_BET && all <= chips && amounts.main <= cap

  return (
    <div class={`table ${sweep ? 'sweep' : ''} ${busy ? 'busy' : ''} ${t.match || me.boss ? 'boss' : ''}`} data-felt={s.prefs.felt} data-back={back}>
      {bar}
      <div class="felt">
        <div class="shoe-box" aria-hidden="true"><div id="shoe"><i /><i /><i /></div></div>
        {t.match && <Score match={t.match} me={me.id} />}

        <section class={`zone facing n${banker ? rival?.hands.length ?? 0 : 1}`} ref={facing} aria-label={rival ? rival.name : 'Croupier'}>
          <p class="who">
            {rival ? <Avatar p={rival} size={24} /> : <i class="bot">{t.mode === 'duel' ? <Icon name="friends" size={16} /> : <BotIcon size={16} />}</i>}
            <b>{rival ? <Name p={rival} /> : t.mode === 'duel' ? 'Ton ami' : 'Croupier'}</b>
            {rival && <small>{!rival.connected ? 'reconnexion…' : t.bank === rival.id ? 'tient la banque' : 'joue'}</small>}
          </p>
          <div class="hands">{banker && rival ? <PlayerHands s={rival} t={t} big /> : bankHand}</div>
          {banker && rival && <Stakes s={rival} />}
          {rival && <Bubble id={rival.id} />}
        </section>

        <div class="middle">
          {(!others.length || rival) && !alone && <Ribbon duel={t.mode === 'duel'} boss={!!t.match} />}
          {net !== null && !sweep && !busy && (
            <p class={`result glass ${net > 0 ? 'up' : net < 0 ? 'down' : ''}`} role="status">
              <b class="num">{net ? signed(net) : 'Égalité'}</b>
              <small>{me.hands.some((h) => h.outcome === 'blackjack') ? 'Blackjack !' : net > 0 ? 'Gagné' : net < 0 ? 'Perdu' : 'Mise rendue'}</small>
            </p>
          )}
        </div>

        {alone && (
          <section class="lobby glass">
            <h2>Invite ton adversaire</h2>
            <p class="muted">Il entre ce code, et la partie commence. Vous tenez la banque chacun votre tour.</p>
            <InviteBody code={t.code} duel />
          </section>
        )}

        {t.mode === 'bot' && !!others.length && (
          <section class="others" aria-label="Autres joueurs">
            {others.map((o) => <OtherSeat key={o.id} s={o} table={t} at={s.tableAt} />)}
            {others.length < MAX_SEATS - 1 && t.phase === 'bet' && (
              <button type="button" class="seat add" onClick={() => setSheet('invite')}>
                <div class="seat-who"><i><Icon name="plus" size={20} /></i></div><b>Inviter</b>
              </button>
            )}
          </section>
        )}

        {!alone && (
          <section class={`zone mine n${banker ? 1 : me.hands.length}`} ref={mine} aria-label="Ton jeu">
            {betting && !broke ? (
              <div class="bets">
                <div class="spots" role="radiogroup" aria-label="Où poser tes jetons">
                  {SPOTS.map(({ id, label }) => (
                    <button key={id} type="button" role="radio" aria-checked={spot === id} class={`spot ${id}`}
                      aria-label={`${label}, ${amounts[id]} jetons`} onClick={() => { setSpot(id); play('tap') }}>
                      {draft[id].length ? <><Stack chips={draft[id]} /><b class="num">{fmt(amounts[id])}</b></> : <span>{label}</span>}
                    </button>
                  ))}
                </div>
                <div class="tray">
                  {CHIPS.map((v) => (
                    <button key={v} type="button" aria-label={`Ajouter ${v}`} disabled={v > room(spot) - amounts[spot]} onClick={(e) => add(v, e.currentTarget)}>
                      <Chip v={v} />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                <div class="hands">{banker ? bankHand : <PlayerHands s={me} t={t} big />}</div>
                {!banker && <Stakes s={me} />}
              </>
            )}
            <Bubble id={me.id} />
          </section>
        )}
      </div>

      <footer class="panel glass">
        <div class="status-row">
          <p class={`status ${busy && net ? (net > 0 ? 'up' : 'down') : ''}`} role="status">
            {!s.roomOnline ? 'Reconnexion…' : busy && net !== null ? (net > 0 ? `Tu gagnes ${fmt(net)}` : net < 0 ? `Tu perds ${fmt(-net)}` : 'Mise rendue') : status(t, me)}
          </p>
          <Timer table={t} at={s.tableAt} />
        </div>
        {insuring ? (
          <div class="insure">
            <Button class="hot" onClick={() => act({ t: 'insure', yes: true })}>M’assurer pour {fmt(Math.floor(me.bet / 2))}</Button>
            <Button class="ghost" onClick={() => act({ t: 'insure', yes: false })}>Pas d’assurance</Button>
          </div>
        ) : (
          <div class={`actions ${myTurn ? '' : 'idle'}`}>
            {ACTIONS.map(({ a, label, icon }) => (
              <button key={a} type="button" class={`btn action ${a} ${s.prefs.advice && myTurn && t.advice === a ? 'advised' : ''}`} disabled={!canAct(a)} onClick={() => doAct(a)}>
                <span>{label}</span><Icon name={icon} size={20} />
              </button>
            ))}
          </div>
        )}
        {broke ? (
          <Button class="big hot" onClick={leaveRoom}>Regagner des jetons</Button>
        ) : (
          <div class={`bet-row ${betting || again ? '' : 'idle'}`}>
            <div class="amount">
              <span><small>{betting || again ? SPOTS.find((x) => x.id === spot)!.label : 'Mise'}</small><b class="num"><ChipDot />{fmt(betting || again ? amounts[spot] : me.bet || amounts.main)}</b></span>
              <button type="button" disabled={!betting || !amounts[spot]} aria-label="Effacer" onClick={() => setAmount(spot, 0)}><Icon name="close" size={16} /></button>
              <button type="button" disabled={!betting || amounts[spot] < MIN_BET * 2} aria-label="Moitié" onClick={() => setAmount(spot, amounts[spot] / 2)}>½</button>
              <button type="button" disabled={!betting || !amounts[spot] || amounts[spot] >= room(spot)} aria-label="Fois deux" onClick={() => setAmount(spot, amounts[spot] * 2)}>×2</button>
            </div>
            <Button class="hot bet" disabled={!biddable} onClick={place}>{again ? 'Rejouer' : 'Miser'}{(betting || again) && all > 0 && <b class="num">{fmt(all)}</b>}</Button>
          </div>
        )}
        <div class="tools">
          <button type="button" class="tool" aria-pressed={s.prefs.sound} aria-label="Sons" onClick={() => setPrefs({ sound: !s.prefs.sound })}><Icon name={s.prefs.sound ? 'sound' : 'mute'} size={20} /></button>
          <button type="button" class="tool" aria-pressed={s.prefs.turbo} aria-label="Mode turbo" onClick={() => { setPrefs({ turbo: !s.prefs.turbo }); act({ t: 'turbo', on: s.prefs.turbo }) }}><Icon name="bolt" size={20} /></button>
          <button type="button" class="tool" aria-pressed={s.prefs.advice} aria-label="Conseil" onClick={() => setPrefs({ advice: !s.prefs.advice })}><Icon name="bulb" size={20} /></button>
          <button type="button" class="tool" aria-label="Tableau des gains" onClick={() => setSheet('pays')}><Icon name="table" size={20} /></button>
          {betting && multi && t.mode === 'bot' && <button type="button" class="tool wide" onClick={() => act({ t: 'skip' })}>Passer</button>}
        </div>
      </footer>

      {sheet === 'invite' && (
        <Sheet title="Inviter à la table" onClose={() => setSheet(null)}><div class="sheet-body"><InviteBody code={t.code} duel={t.mode === 'duel'} /></div></Sheet>
      )}
      {sheet === 'pays' && (
        <Sheet title="Les gains" onClose={() => setSheet(null)}>
          <div class="sheet-body">
            <Pays title="Paires" hint="Tes deux premières cartes forment une paire." rows={payRows(PAIRS_PAY)} />
            <Pays title="21+3" hint="Tes deux cartes et celle d’en face forment une main de poker." rows={payRows(TRIO_PAY)} />
            <Pays title="La table" hint="Face au bot, le croupier s’arrête à 17." rows={[{ name: 'Blackjack', pay: '3 pour 2' }, { name: 'Assurance', pay: '2 pour 1' }]} />
          </div>
        </Sheet>
      )}
      {scene && <BossEvent key={scene.kind} scene={scene} onDone={() => setScene(null)} />}
      {s.chatOpen && <ChatSheet onClose={() => openChat(false)} />}
      {sheet === 'leave' && (
        <Sheet title="Quitter la table ?" onClose={() => setSheet(null)}>
          <div class="sheet-body">
            <p class="muted">{banker ? 'Le bot finira ta main à ta place.' : t.phase === 'bet' ? 'Ta mise te sera rendue.' : 'Ta main sera jouée en restant, et tes gains éventuels crédités.'}</p>
            <Button class="big danger" onClick={leaveRoom}>Quitter</Button>
          </div>
        </Sheet>
      )}
    </div>
  )
}
