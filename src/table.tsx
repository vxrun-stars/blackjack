import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { isBlackjack, total, type Action, type Outcome } from '../shared/engine'
import { CHIPS, MAX_BET, MAX_SEATS, MIN_BET, REACTIONS, REFILL, type HandView, type SeatView, type TableView } from '../shared/protocol'
import { Chip, forgetPlaces, PlayingCard, setChipOrigin, Stack, toChips } from './cards'
import { buzz, play } from './sound'
import { act, leaveRoom, set, share, tell, useStore } from './store'
import { Avatar, Button, ChipDot, Count, fmt, Icon, Sheet } from './ui'

const OUTCOME: Record<Outcome, string> = {
  blackjack: 'Blackjack !', win: 'Gagné', push: 'Égalité', lose: 'Perdu', bust: 'Sauté',
}
/** Chaque carte est posée un peu de travers, toujours pareil pour une même carte. */
const tilt = (id: number) => (((id * 37) % 11) - 5) * 0.45

const sumChips = (c: number[]) => c.reduce((a, b) => a + b, 0)
const stakeOf = (s: SeatView) => s.hands.reduce((a, h) => a + h.bet, 0) + (s.insurance ?? 0)
const backOf = (s: SeatView) => s.hands.reduce((a, h) => a + h.paid, 0) + s.insurancePaid

function Total({ cards }: { cards: { r: HandView['cards'][number]['r'] }[] }) {
  if (!cards.length) return null
  const { value, soft } = total(cards)
  return <span class="total num">{soft && value < 21 ? `${value - 10}/${value}` : value}</span>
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

function Hand({ h, active, single }: { h: HandView; active: boolean; single: boolean }) {
  const bj = isBlackjack({ cards: h.cards, split: !single })
  return (
    <div class={`hand ${active ? 'active' : ''} ${h.outcome ?? ''}`}>
      <div class="cards">{h.cards.map((c) => <PlayingCard key={c.id} card={c} tilt={tilt(c.id)} />)}</div>
      <div class="hand-info">
        {h.outcome ? <b class={`verdict ${h.outcome}`}>{OUTCOME[h.outcome]}</b> : bj ? <b class="verdict blackjack">Blackjack !</b> : <Total cards={h.cards} />}
        {!single && <span class="mini-bet num">{fmt(h.bet)}</span>}
      </div>
    </div>
  )
}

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
    : table.phase === 'payout' && s.hands.length ? (net > 0 ? `+${fmt(net)}` : net < 0 ? `−${fmt(-net)}` : 'Égalité')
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
      <b>{s.name}</b>
      <small class={table.phase === 'payout' && net > 0 ? 'up' : outcome === 'lose' || outcome === 'bust' ? 'down' : ''}>
        {!!s.bet && table.phase !== 'payout' && s.connected && <ChipDot />}{note}
      </small>
      <Bubble id={s.id} />
    </div>
  )
}

function status(t: TableView, me: SeatView): string {
  const inRound = me.hands.length > 0
  switch (t.phase) {
    case 'bet':
      if (me.bet) return 'On attend les autres'
      if (me.skip) return 'Tu regardes cette donne'
      return 'Fais ta mise'
    case 'deal':
      return t.shuffled ? 'Nouveau sabot, on distribue' : 'On distribue'
    case 'insurance':
      return inRound && me.insurance === null ? 'Le croupier montre un as' : 'Assurance en cours'
    case 'play':
      if (t.turn?.seat === me.id) return me.hands.length > 1 ? `À toi, main ${t.turn.hand + 1}` : 'À toi de jouer'
      return `Au tour de ${t.seats.find((s) => s.id === t.turn?.seat)?.name ?? '…'}`
    case 'dealer':
      return 'Au croupier'
    case 'payout': {
      if (!inRound) return 'Prochaine donne dans un instant'
      const net = backOf(me) - stakeOf(me)
      return net > 0 ? `Tu gagnes ${fmt(net)}` : net < 0 ? `Tu perds ${fmt(-net)}` : 'Mise rendue'
    }
  }
}

function InviteSheet({ code, onClose }: { code: string; onClose: () => void }) {
  const { me, table } = useStore()
  const [sent, setSent] = useState<string[]>([])
  const here = new Set(table?.seats.map((s) => s.id))
  const friends = me?.friends.filter((f) => f.online && !here.has(f.id)) ?? []
  return (
    <Sheet title="Inviter à la table" onClose={onClose}>
      <div class="sheet-body">
        <p class="bigcode" aria-label={`Code ${[...code].join(' ')}`}>{[...code].map((c, i) => <span key={i}>{c}</span>)}</p>
        <Button class="big" onClick={() => share(`Rejoins ma table sur Banco avec le code ${code}`, `${location.origin}/t/${code}`)}>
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
      </div>
    </Sheet>
  )
}

function ChatSheet({ onClose }: { onClose: () => void }) {
  const { chat, me } = useStore()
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
              {head && <small style={{ '--c': l.color }}>{l.name}</small>}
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

const ACTIONS: { a: Action; label: string; key: string }[] = [
  { a: 'stand', label: 'Rester', key: 'r' },
  { a: 'hit', label: 'Tirer', key: 't' },
  { a: 'double', label: 'Doubler', key: 'd' },
  { a: 'split', label: 'Séparer', key: 's' },
]

export function Table() {
  const s = useStore()
  const live = s.table
  const [view, setView] = useState<TableView | null>(live)
  const [sweep, setSweep] = useState(false)
  const [draft, setDraft] = useState<number[]>([])
  const [last, setLast] = useState<number[]>([])
  const [sheet, setSheet] = useState<'invite' | 'leave' | null>(null)
  /** Coup envoyé, en attente de la réponse de la table : évite le double appui. */
  const [sent, setSent] = useState<TableView | null>(null)

  // En fin de donne, on laisse le croupier ramasser les cartes avant de vider le tapis.
  useLayoutEffect(() => {
    if (!live) return setView(null)
    if (view?.dealer.length && !live.dealer.length) {
      setSweep(true)
      const t = setTimeout(() => {
        forgetPlaces()
        setSweep(false)
        setView(live)
      }, 300)
      return () => clearTimeout(t)
    }
    setView(live)
  }, [live])

  const t = view
  const me = t?.seats.find((x) => x.id === s.me?.id)
  const myTurn = !!t && !!me && t.turn?.seat === me.id && t.phase === 'play'
  const multi = (t?.seats.length ?? 0) > 1

  useEffect(() => {
    if (myTurn && multi) {
      play('turn')
      buzz(20)
    }
  }, [myTurn])
  useEffect(() => {
    if (t?.phase !== 'payout' || !me?.hands.length) return
    const net = backOf(me) - stakeOf(me)
    if (me.hands.some((h) => h.outcome === 'blackjack')) {
      play('blackjack')
      buzz([20, 50, 20, 50, 40])
    } else if (net > 0) {
      play('win')
      buzz([15, 40, 25])
    } else play('chips')
  }, [t?.phase, t?.round])

  useLayoutEffect(() => setDraft([]), [t?.round])

  const canAct = (a: Action) => myTurn && !sweep && sent !== live && t.actions.includes(a)
  const doAct = (a: Action) => {
    if (!canAct(a) || !act({ t: 'act', a })) return
    if (a === 'double' || a === 'split') play('chip')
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
  const bar = (
    <header class="table-bar">
      <button type="button" class="round" aria-label="Quitter la table" onClick={() => (me?.bet ? setSheet('leave') : leaveRoom())}><Icon name="back" /></button>
      <button type="button" class="code-pill" aria-label="Inviter" onClick={() => setSheet('invite')}>
        <span class="mono">{s.room}</span><Icon name="share" size={16} />
      </button>
      <button type="button" class="round" aria-label={`Discussion${s.unread ? `, ${s.unread} non lus` : ''}`} onClick={() => openChat(true)}>
        <Icon name="chat" />{!!s.unread && <b class="badge">{s.unread}</b>}
      </button>
    </header>
  )
  if (!t || !me)
    return <div class="table" data-felt={s.prefs.felt}>{bar}<p class="wait">On t’installe à la table…</p></div>

  const others = t.seats.filter((x) => x.id !== me.id)
  const known = t.dealer.filter((c) => !('hidden' in c))
  const staked = sumChips(draft)
  const affordable = Math.min(me.chips, MAX_BET)
  const again = sumChips(last)
  const betting = t.phase === 'bet' && !me.bet && !me.skip && !sweep
  const net = backOf(me) - stakeOf(me)

  const place = (chips: number[]) => {
    if (!act({ t: 'bet', amount: sumChips(chips) })) return
    setLast(chips)
    setDraft(chips)
    buzz(10)
  }
  // La pile posée reste celle qu'on a composée ; elle grossit si on double ou sépare.
  const stake = stakeOf(me) || me.bet
  const pile = betting ? draft : stake === staked ? draft : toChips(stake)
  const pileFate = t.phase === 'payout' && me.hands.length ? (net > 0 ? 'won' : net < 0 ? 'lost' : 'back') : ''

  return (
    <div class={`table ${sweep ? 'sweep' : ''}`} data-felt={s.prefs.felt}>
      {bar}
      <div class="felt">
        <div class="shoe-box" aria-hidden="true"><div id="shoe" /></div>

        <section class="dealer" aria-label="Croupier">
          <div class="cards">{t.dealer.map((c) => <PlayingCard key={c.id} card={c} tilt={tilt(c.id)} />)}</div>
          <Total cards={known as { r: HandView['cards'][number]['r'] }[]} />
        </section>

        <svg class="print" viewBox="0 0 360 64" aria-hidden="true">
          <path id="arc1" d="M20 14Q180 66 340 14" fill="none" />
          <path id="arc2" d="M36 34Q180 80 324 34" fill="none" />
          <text class="p1"><textPath href="#arc1" startOffset="50%" text-anchor="middle">BLACKJACK PAIE 3 POUR 2</textPath></text>
          <text class="p2"><textPath href="#arc2" startOffset="50%" text-anchor="middle">Le croupier reste à 17 · Assurance 2 pour 1</textPath></text>
        </svg>

        <section class="others" aria-label="Autres joueurs">
          {others.map((o) => <OtherSeat key={o.id} s={o} table={t} at={s.tableAt} />)}
          {others.length < MAX_SEATS - 1 && t.phase === 'bet' && (
            <button type="button" class="seat add" onClick={() => setSheet('invite')}>
              <div class="seat-who"><i><Icon name="plus" size={20} /></i></div><b>Inviter</b>
            </button>
          )}
        </section>

        <section class={`mine n${me.hands.length}`} aria-label="Ton jeu">
          {me.hands.map((h, i) => <Hand key={i} h={h} single={me.hands.length === 1} active={myTurn && me.hands.length > 1 && t.turn!.hand === i} />)}
          {!me.hands.length && (
            <button type="button" class={`spot ${pile.length ? 'full' : ''}`} disabled={!betting || !draft.length}
              aria-label={staked ? `Mise ${staked}, touche pour retirer un jeton` : 'Ta mise'} onClick={() => setDraft(draft.slice(0, -1))} />
          )}
          <div class={`pile ${pileFate} ${me.hands.length ? 'side' : ''}`}>
            {!!pile.length && <><Stack chips={pile} /><b class="num">{fmt(sumChips(pile))}</b></>}
          </div>
          <Bubble id={me.id} />
        </section>
      </div>

      <footer class="rail">
        <p class={`status ${pileFate}`} role="status">{!s.roomOnline ? 'Reconnexion…' : status(t, me)}</p>
        <Timer table={t} at={s.tableAt} />
        {betting ? (
          me.chips < MIN_BET ? (
            <div class="controls one"><Button class="big" onClick={() => { tell({ t: 'refill' }); leaveRoom() }}>Reprendre {fmt(REFILL)} jetons</Button></div>
          ) : (
            <>
              <div class="tray">
                {CHIPS.map((v) => (
                  <button key={v} type="button" aria-label={`Ajouter ${v}`} disabled={staked + v > affordable}
                    onClick={(e) => { setChipOrigin(e.currentTarget); setDraft([...draft, v]); play('chip'); buzz(6) }}>
                    <Chip v={v} />
                  </button>
                ))}
              </div>
              <div class="controls">
                {draft.length ? (
                  <><Button class="ghost" onClick={() => setDraft([])}>Effacer</Button><Button class="wide" onClick={() => place(draft)}>Miser {fmt(staked)}</Button></>
                ) : (
                  <>
                    {multi && <Button class="ghost" onClick={() => act({ t: 'skip' })}>Passer</Button>}
                    <Button class="wide" disabled={!again || again > affordable} onClick={() => { play('chips'); place(last) }}>
                      {again ? `Remiser ${fmt(again)}` : 'Pose tes jetons'}
                    </Button>
                  </>
                )}
              </div>
            </>
          )
        ) : t.phase === 'insurance' && me.hands.length && me.insurance === null ? (
          <div class="insure">
            <p>S’il a blackjack, l’assurance te paie 2 pour 1. {s.prefs.advice && 'À long terme, mieux vaut refuser.'}</p>
            <div class="controls">
              <Button class="ghost" onClick={() => act({ t: 'insure', yes: false })}>Non merci</Button>
              <Button class="wide" onClick={() => act({ t: 'insure', yes: true })}>M’assurer pour {fmt(Math.floor(me.bet / 2))}</Button>
            </div>
          </div>
        ) : (
          <div class={`actions ${myTurn ? '' : 'idle'}`}>
            {ACTIONS.map(({ a, label }) => (
              <Button key={a} class={`act-${a} ${s.prefs.advice && myTurn && t.advice === a ? 'advised' : ''}`} disabled={!canAct(a)} onClick={() => doAct(a)}>{label}</Button>
            ))}
          </div>
        )}
        <div class="purse"><Avatar p={me} size={26} /><b>{me.name}</b><span class="balance small"><ChipDot /><Count value={betting ? me.chips - staked : me.chips} /></span></div>
      </footer>

      {sheet === 'invite' && <InviteSheet code={t.code} onClose={() => setSheet(null)} />}
      {s.chatOpen && <ChatSheet onClose={() => openChat(false)} />}
      {sheet === 'leave' && (
        <Sheet title="Quitter la table ?" onClose={() => setSheet(null)}>
          <div class="sheet-body">
            <p class="muted">{t.phase === 'bet' ? 'Ta mise te sera rendue.' : 'Ta main sera jouée en restant, et tes gains éventuels crédités.'}</p>
            <Button class="big danger" onClick={leaveRoom}>Quitter</Button>
          </div>
        </Sheet>
      )}
    </div>
  )
}
