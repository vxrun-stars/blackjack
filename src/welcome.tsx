import { useEffect, useState } from 'preact/hooks'
import { cleanCode, COLORS, START_CHIPS, WELCOME_GIFT, type Providers } from '../shared/protocol'
import { Login } from './login'
import { finish, providers, recover, signup, toast } from './store'
import { Avatar, Button, fmt, Logo, Sheet } from './ui'

export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div class="colors" role="radiogroup" aria-label="Ta couleur">
      {COLORS.map((c, i) => (
        <button key={c} type="button" role="radio" aria-checked={c === value} aria-label={`Couleur ${i + 1}`}
          style={{ '--c': c }} onClick={() => onChange(c)} />
      ))}
    </div>
  )
}

export function Welcome({ link }: { link: { kind: 't' | 'a'; code: string } | null }) {
  const [on, setOn] = useState<Providers | null>(null)
  const [ticket, setTicket] = useState<string | null>(null)
  useEffect(() => {
    let timer = 0
    const ask = () => providers().then(setOn, () => (timer = window.setTimeout(ask, 2000)))
    void ask()
    return () => clearTimeout(timer)
  }, [])
  const [name, setName] = useState('')
  const [color, setColor] = useState(() => COLORS[Math.floor(Math.random() * COLORS.length)]!)
  const [busy, setBusy] = useState(false)
  const [recovering, setRecovering] = useState(false)
  const [code, setCode] = useState('')
  const [invite, setInvite] = useState(link?.code ?? '')
  const [asked, setAsked] = useState(!!link?.code)

  const attempt = async (job: () => Promise<void>) => {
    setBusy(true)
    try {
      await job()
    } catch (e) {
      toast((e as Error).message, 'error')
      setBusy(false)
    }
  }

  if (!on) return <div class="welcome wait-in"><Logo size={56} /></div>
  const must = on.mail

  return (
    <div class="welcome">
      {must && !ticket ? (
        <div class="hello">
          <Logo size={44} />
          <h1>Entre dans la partie</h1>
          <p class="muted">{fmt(START_CHIPS)} jetons t’attendent. Ce sont les mêmes partout : contre le bot, contre tes amis, sur tous tes téléphones.</p>
          <Login onTicket={async (t) => { if ((await finish(t)) === 'fresh') setTicket(t) }} />
          <button type="button" class="link" onClick={() => setRecovering(true)}>J’ai un code de secours</button>
        </div>
      ) : (
      <form class="hello" onSubmit={(e) => { e.preventDefault(); void attempt(() => signup(name, color, invite, ticket ?? undefined)) }}>
        <Logo size={44} />
        <h1>Comment on t’appelle à la table ?</h1>
        <label class="name-field">
          <Avatar p={{ name: name.trim() || '?', color }} size={52} />
          <input value={name} maxLength={14} placeholder="Ton pseudo" aria-label="Ton pseudo" autocomplete="nickname"
            autocorrect="off" spellcheck={false} enterkeyhint="go" onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        <ColorPicker value={color} onChange={setColor} />
        {asked ? (
          <label class="invite-field">
            <span>Code d’invitation<small>{WELCOME_GIFT} jetons en plus au départ</small></span>
            <input class="mono" value={invite} placeholder="CODE" aria-label="Code d’invitation" autocapitalize="characters" autocorrect="off"
              autocomplete="off" spellcheck={false} onInput={(e) => setInvite(cleanCode(e.currentTarget.value.replace(/^.*\/[at]\//i, ''), 8))} />
          </label>
        ) : (
          <button type="button" class="link" onClick={() => setAsked(true)}>Un ami m’a donné un code</button>
        )}
        <Button type="submit" class="big hot" busy={busy && !recovering} disabled={name.trim().length < 2}>
          {link?.kind === 't' ? 'Rejoindre la table' : 'Commencer'}
        </Button>
        {!must && <button type="button" class="link" onClick={() => setRecovering(true)}>J’ai déjà un compte</button>}
      </form>
      )}
      <p class="fine">Jetons fictifs uniquement. On ne gagne pas d’argent et on n’en dépense pas.</p>
      {recovering && (
        <Sheet title="Retrouver mon compte" onClose={() => setRecovering(false)}>
          <form class="sheet-body" onSubmit={(e) => { e.preventDefault(); void attempt(() => recover(code)) }}>
            <p class="muted">Colle ton code de secours. Tu le trouves sur ton ancien appareil, dans Profil.</p>
            <input class="field mono" value={code} placeholder="XXXXXXXX-XXXXXXXX-XXXXXXXX" aria-label="Code de secours"
              autocapitalize="characters" autocorrect="off" spellcheck={false} onInput={(e) => setCode(e.currentTarget.value)} />
            <Button type="submit" class="big" busy={busy}>Retrouver</Button>
          </form>
        </Sheet>
      )}
    </div>
  )
}
