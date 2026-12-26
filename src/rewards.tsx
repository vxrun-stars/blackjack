import { useEffect, useRef, useState } from 'preact/hooks'
import { cardValue, total, type Action } from '../shared/engine'
import { MIN_BET, type MeView, type QuizView } from '../shared/protocol'
import { QUIZ_GAIN, QUIZ_SIZE, WHEEL } from '../shared/rewards'
import { Face } from './cards'
import { burst } from './fx'
import { pushOn, pushPossible } from './push'
import { buzz, play } from './sound'
import { set, setPrefs, tell, useStore } from './store'
import { Button, calm, ChipDot, fmt, Icon, LOGO_PATH, Sheet } from './ui'

const SLICE = 360 / WHEEL.length
const TINTS = ['#e23c48', '#1d3fa8', '#ff7a3d', '#12245f']
const at = (deg: number, r: number) => [100 + r * Math.sin((deg * Math.PI) / 180), 100 - r * Math.cos((deg * Math.PI) / 180)] as const

/** Chaque case est centrée sur son angle : la case 0 est sous la flèche quand la roue est à zéro. */
function Wheel() {
  return (
    <svg viewBox="0 0 200 200" aria-hidden="true">
      <circle cx="100" cy="100" r="99" fill="#0a1233" />
      <circle cx="100" cy="100" r="96.5" fill="none" stroke="#ffd34d" stroke-width="3" />
      {WHEEL.map((v, i) => {
        const [x0, y0] = at((i - 0.5) * SLICE, 94)
        const [x1, y1] = at((i + 0.5) * SLICE, 94)
        const top = v === Math.max(...WHEEL)
        return (
          <g key={i}>
            <path d={`M100 100L${x0} ${y0}A94 94 0 0 1 ${x1} ${y1}Z`} fill={top ? '#ffd34d' : TINTS[i % TINTS.length]} stroke="#0a1233" stroke-width="1" />
            <text x="100" y="33" transform={`rotate(${i * SLICE} 100 100)`} text-anchor="middle" fill={top ? '#3b2600' : '#fff'}>{fmt(v)}</text>
          </g>
        )
      })}
      <circle cx="100" cy="100" r="21" fill="#0a1233" />
      <circle cx="100" cy="100" r="18" fill="#fff" />
      <path d={LOGO_PATH} fill="#d42c39" transform="translate(89.500 89.500) scale(.21)" />
    </svg>
  )
}

function WheelSheet({ me, onClose }: { me: MeView; onClose: () => void }) {
  const { spin } = useStore()
  const disc = useRef<HTMLDivElement>(null)
  const pin = useRef<HTMLElement>(null)
  const [phase, setPhase] = useState<'ready' | 'asked' | 'turning' | 'done'>(me.wheelReady ? 'ready' : 'done')
  const [won, setWon] = useState<number | null>(null)

  useEffect(() => {
    if (!spin || phase !== 'asked') return
    const { slot } = spin
    const finish = () => {
      setWon(WHEEL[slot]!)
      setPhase('done')
      play(WHEEL[slot]! >= 1000 ? 'blackjack' : 'win')
      buzz([20, 40, 60])
      burst(pin.current, WHEEL[slot]! >= 1000 ? 70 : 34)
    }
    // La flèche ne tombe jamais pile sur un bord, ni toujours au milieu.
    const end = 360 * 6 - slot * SLICE + (Math.random() - 0.5) * SLICE * 0.7
    const el = disc.current!
    setPhase('turning')
    if (calm()) {
      el.style.transform = `rotate(${end}deg)`
      return finish()
    }
    const turn = el.animate([{ transform: 'rotate(0deg)' }, { transform: `rotate(${end}deg)` }], { duration: SPIN_MS, easing: 'cubic-bezier(.13,.62,.12,1)', fill: 'forwards' })
    let last = 0
    let raf = requestAnimationFrame(function tick() {
      const m = new DOMMatrix(getComputedStyle(el).transform)
      const notch = Math.floor((((Math.atan2(m.b, m.a) * 180) / Math.PI + 360 + SLICE / 2) % 360) / SLICE)
      if (notch !== last) {
        last = notch
        play('tap')
        pin.current?.animate([{ transform: 'rotate(-16deg)' }, { transform: 'none' }], { duration: 130, easing: 'ease-out' })
      }
      raf = requestAnimationFrame(tick)
    })
    turn.finished.then(finish, () => {}).finally(() => cancelAnimationFrame(raf))
    return () => cancelAnimationFrame(raf)
  }, [spin])

  const go = () => {
    set({ spin: null })
    if (tell({ t: 'spin' })) setPhase('asked')
  }
  return (
    <Sheet title="La roue du jour" onClose={onClose}>
      <div class="sheet-body center">
        <div class="wheel">
          <i class="pin" ref={pin} />
          <div class="disc" ref={disc}><Wheel /></div>
        </div>
        <p class="wheel-say" role="status">
          {won !== null ? <b class="won">+{fmt(won)}</b> : phase === 'done' ? 'Tu l’as déjà tournée. Elle revient à minuit.' : phase === 'ready' ? 'Huit cases, la même chance pour chacune.' : ' '}
        </p>
        {phase === 'done'
          ? <Button class="big" onClick={onClose}>{won !== null ? 'Encaisser' : 'Fermer'}</Button>
          : <Button class="big hot" busy={phase !== 'ready'} onClick={go}>Tourner</Button>}
      </div>
    </Sheet>
  )
}
const SPIN_MS = 4600

const MOVES: Record<Action, string> = { hit: 'Tirer', stand: 'Rester', double: 'Doubler', split: 'Séparer' }

function why(q: NonNullable<QuizView['now']>, best: Action): string {
  const { value, soft } = total(q.cards)
  const up = cardValue(q.up.r)
  const facing = up === 11 ? 'un as' : `un ${up}`
  if (best === 'split') return `Deux mains séparées valent mieux que cette paire contre ${facing}.`
  if (best === 'double') return `Tu pars de ${value} contre ${facing} : c’est le moment de miser plus.`
  if (best === 'stand') return up <= 6 && value < 17 ? `Avec ${facing}, le croupier saute souvent. Laisse-le tirer.` : `À ${value}, tirer te coûterait plus que rester.`
  return soft ? 'Avec un as, tirer une carte ne peut pas te faire sauter.' : value <= 11 ? `À ${value}, aucune carte ne te fait sauter.` : `À ${value} contre ${facing}, rester perd plus souvent.`
}

function QuizSheet({ me, onClose }: { me: MeView; onClose: () => void }) {
  const { answered } = useStore()
  // La question affichée reste en place pendant qu'on lit la réponse.
  const [q, setQ] = useState(me.quiz.now)
  const [pick, setPick] = useState<Action | null>(null)
  const gain = useRef<HTMLElement>(null)
  const over = answered?.gain ?? null

  useEffect(() => {
    set({ answered: null })
    if (!me.quiz.now) tell({ t: 'quiz' })
  }, [])
  useEffect(() => {
    if (!q && me.quiz.now) setQ(me.quiz.now)
  }, [me.quiz.now])
  useEffect(() => {
    if (!answered) return
    play(answered.right ? 'gain' : 'lose')
    buzz(answered.right ? 15 : [10, 50, 10])
  }, [answered])
  const [ended, setEnded] = useState(false)
  useEffect(() => {
    if (!ended) return
    play('win')
    burst(gain.current, 34)
  }, [ended])

  const answer = (a: Action) => {
    if (pick || !tell({ t: 'answer', a })) return
    setPick(a)
  }
  const next = () => {
    if (over !== null) return setEnded(true)
    setPick(null)
    set({ answered: null })
    setQ(me.quiz.now)
  }
  return (
    <Sheet title="Le défi" onClose={onClose}>
      {ended ? (
        <div class="sheet-body center">
          <p class="wheel-say"><b class="won" ref={gain}>+{fmt(over!)}</b></p>
          <p class="muted">{over! >= QUIZ_SIZE * QUIZ_GAIN ? 'Sans faute, bravo.' : 'Reviens demain pour cinq nouvelles mains.'}</p>
          <Button class="big" onClick={onClose}>Encaisser</Button>
        </div>
      ) : !q ? <div class="sheet-body"><p class="muted">On mélange…</p></div> : (
        <div class="sheet-body quiz">
          <div class="pips" aria-label={`Main ${q.i + 1} sur ${QUIZ_SIZE}`}>{Array.from({ length: QUIZ_SIZE }, (_, i) => <i key={i} class={i < q.i ? 'past' : i === q.i ? 'now' : ''} />)}</div>
          <div class="deal" key={q.i}>
            <div><small>En face</small><span class="mini"><Face r={q.up.r} s={q.up.s} /></span></div>
            <div><small>Toi, {total(q.cards).value}</small><span class="pair">{q.cards.map((c) => <span key={c.id} class="mini"><Face r={c.r} s={c.s} /></span>)}</span></div>
          </div>
          <p class="quiz-say" role="status">{pick && answered ? <><b class={answered.right ? 'yes' : 'no'}>{answered.right ? `Bien vu, +${QUIZ_GAIN}` : `Non : ${MOVES[answered.best]}`}</b>{why(q, answered.best)}</> : 'Quel est le meilleur coup ?'}</p>
          <div class="quiz-moves">
            {q.moves.map((a) => (
              <Button key={a} class={`ghost ${pick && answered ? (a === answered.best ? 'right' : a === pick ? 'wrong' : 'off') : ''}`} disabled={!!pick} onClick={() => answer(a)}>{MOVES[a]}</Button>
            ))}
          </div>
          <Button class="big hot" disabled={!pick || !answered} onClick={next}>{over !== null ? 'Voir mon gain' : 'Suivant'}</Button>
        </div>
      )}
    </Sheet>
  )
}

const hour = (t: number) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', ' h ')

/** Tout ce qui permet de regagner des jetons, au même endroit. */
export function Rewards() {
  const { me, prefs, pushHere } = useStore()
  const [open, setOpen] = useState<'wheel' | 'quiz' | null>(null)
  if (!me) return null
  const broke = me.chips < MIN_BET
  const { quiz } = me
  return (
    <section class="rewards">
      <h2>{broke ? 'Plus de jetons ? Voilà comment te refaire' : 'Tes jetons du jour'}</h2>
      <div class="gains">
        <button type="button" class="choice glass" disabled={!me.wheelReady} onClick={() => setOpen('wheel')}>
          <i class="wheel-mini"><Wheel /></i><b>La roue</b><small>{me.wheelReady ? `Jusqu’à ${fmt(Math.max(...WHEEL))} jetons` : 'Revient à minuit'}</small>
        </button>
        <button type="button" class="choice glass" disabled={!quiz.ready} onClick={() => setOpen('quiz')}>
          <i class="duo"><Icon name="bulb" size={26} /></i><b>Le défi</b>
          <small>{quiz.now ? 'À finir' : quiz.ready ? `Cinq mains, jusqu’à ${fmt(QUIZ_SIZE * QUIZ_GAIN)}` : quiz.at ? `Le prochain à ${hour(quiz.at)}` : 'Revient à minuit'}</small>
        </button>
      </div>
      <ul class="list missions">
        {me.missions.map((m) => (
          <li key={m.id} class={m.claimed ? 'claimed' : ''}>
            <span>
              <b>{m.label}</b>
              <span class="bar"><i style={{ transform: `scaleX(${m.done / m.goal})` }} /></span>
            </span>
            {m.claimed ? <span class="tick"><Icon name="check" size={20} /></span>
              : m.done >= m.goal ? <Button class="small hot" onClick={(e) => { if (tell({ t: 'claim', mission: m.id })) { play('gain'); burst(e.currentTarget as Element, 18) } }}>+{fmt(m.gain)}</Button>
              : <span class="prize"><ChipDot />{fmt(m.gain)}<small>{m.done} / {m.goal}</small></span>}
          </li>
        ))}
      </ul>
      {!pushHere && !prefs.pushAsked && pushPossible() && Notification.permission === 'default' && (
        <div class="row-card ask">
          <Icon name="bell" size={26} />
          <span><b>Te prévenir ?</b><small>Quand ta roue est prête, ou pour te refaire. Deux par jour au plus.</small></span>
          <button type="button" class="link" onClick={() => setPrefs({ pushAsked: true })}>Non</button>
          <Button class="small" onClick={() => { void pushOn(); setPrefs({ pushAsked: true }) }}>Oui</Button>
        </div>
      )}
      {open === 'wheel' && <WheelSheet me={me} onClose={() => setOpen(null)} />}
      {open === 'quiz' && <QuizSheet me={me} onClose={() => setOpen(null)} />}
    </section>
  )
}
