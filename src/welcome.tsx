import { useState } from 'preact/hooks'
import { COLORS } from '../shared/protocol'
import { recover, signup, toast } from './store'
import { Avatar, Button, Logo, Sheet } from './ui'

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

export function Welcome({ link }: { link: { kind: 't' | 'a' } | null }) {
  const [name, setName] = useState('')
  const [color, setColor] = useState(() => COLORS[Math.floor(Math.random() * COLORS.length)]!)
  const [busy, setBusy] = useState(false)
  const [recovering, setRecovering] = useState(false)
  const [code, setCode] = useState('')

  const attempt = async (job: () => Promise<void>) => {
    setBusy(true)
    try {
      await job()
    } catch (e) {
      toast((e as Error).message, 'error')
      setBusy(false)
    }
  }

  return (
    <div class="welcome">
      <form onSubmit={(e) => { e.preventDefault(); void attempt(() => signup(name, color)) }}>
        <Logo size={44} />
        <h1>Comment on t’appelle à la table ?</h1>
        <label class="name-field">
          <Avatar p={{ name: name.trim() || '?', color }} size={52} />
          <input value={name} maxLength={14} placeholder="Ton pseudo" aria-label="Ton pseudo" autocomplete="nickname"
            autocorrect="off" spellcheck={false} enterkeyhint="go" onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        <ColorPicker value={color} onChange={setColor} />
        <Button type="submit" class="big" busy={busy && !recovering} disabled={name.trim().length < 2}>
          {link?.kind === 't' ? 'Rejoindre la table' : 'Commencer'}
        </Button>
        <button type="button" class="link" onClick={() => setRecovering(true)}>J’ai déjà un compte</button>
      </form>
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
