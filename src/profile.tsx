import { BACKS } from '../shared/protocol'
import { useEffect, useState } from 'preact/hooks'
import type { Providers } from '../shared/protocol'
import { Login } from './login'
import { pushBlocked, pushOff, pushOn, pushPossible } from './push'
import { copy, finish, logout, providers, setPrefs, state, tell, useStore, type Prefs } from './store'
import { Avatar, Button, ChipDot, Count, fmt, Icon, Sheet, Switch } from './ui'
import { Back } from './cards'
import { ColorPicker } from './welcome'

const FELTS: { id: Prefs['felt']; label: string }[] = [
  { id: 'nuit', label: 'Nuit' },
  { id: 'vert', label: 'Vert' },
  { id: 'bleu', label: 'Bleu' },
  { id: 'bordeaux', label: 'Bordeaux' },
  { id: 'ardoise', label: 'Ardoise' },
]

function EditSheet({ onClose }: { onClose: () => void }) {
  const me = state.me!
  const [name, setName] = useState(me.name)
  const [color, setColor] = useState(me.color)
  return (
    <Sheet title="Modifier" onClose={onClose}>
      <form class="sheet-body" onSubmit={(e) => { e.preventDefault(); if (tell({ t: 'profile', name, color })) onClose() }}>
        <label class="name-field">
          <Avatar p={{ name: name.trim() || '?', color }} size={52} />
          <input value={name} maxLength={14} aria-label="Ton pseudo" autocorrect="off" spellcheck={false}
            enterkeyhint="done" onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        <ColorPicker value={color} onChange={setColor} />
        <Button type="submit" class="big" disabled={name.trim().length < 2}>Enregistrer</Button>
      </form>
    </Sheet>
  )
}

function BackupSheet({ onClose }: { onClose: () => void }) {
  const { account } = useStore()
  const [sure, setSure] = useState(false)
  if (!account) return null
  const code = `${account.id}${account.secret}`.match(/.{8}/g)!.join('-')
  return (
    <Sheet title="Code de secours" onClose={onClose}>
      <div class="sheet-body">
        <p class="muted">Il sert à retrouver ton compte sur un autre téléphone. Garde-le pour toi : avec lui, on peut jouer à ta place.</p>
        <p class="field mono secret">{code}</p>
        <Button class="big" onClick={() => copy(code, 'Code copié')}><Icon name="copy" size={20} /> Copier</Button>
        <Button class={`big ${sure ? 'danger' : 'ghost'}`} onClick={() => (sure ? void pushOff().then(logout) : setSure(true))}>
          {sure ? 'J’ai noté mon code, me déconnecter' : 'Se déconnecter de cet appareil'}
        </Button>
      </div>
    </Sheet>
  )
}

export function Profile() {
  const { me, prefs, pushHere } = useStore()
  const [sheet, setSheet] = useState<'edit' | 'backup' | 'login' | null>(null)
  const [on, setOn] = useState<Providers | null>(null)
  useEffect(() => void providers().then(setOn, () => {}), [])
  if (!me) return <h1 class="title">Profil</h1>
  const { hands, wins, blackjacks, best } = me.stats
  return (
    <>
      <h1 class="title">Profil</h1>
      <button type="button" class="me-card" onClick={() => setSheet('edit')}>
        <Avatar p={me} size={64} />
        <span><b>{me.name}</b><span class="balance"><ChipDot /><Count value={me.chips} /></span></span>
        <em>Modifier</em>
      </button>
      <dl class="stats">
        <div><dt>Mains jouées</dt><dd>{fmt(hands)}</dd></div>
        <div><dt>Gagnées</dt><dd>{hands ? `${Math.round((wins / hands) * 100)} %` : '–'}</dd></div>
        <div><dt>Blackjacks</dt><dd>{fmt(blackjacks)}</dd></div>
        <div><dt>Plus gros gain</dt><dd>{fmt(best)}</dd></div>
      </dl>
      <section class="block">
        <h2>Le tapis</h2>
        <div class="felts" role="radiogroup" aria-label="Couleur du tapis">
          {FELTS.map((f) => (
            <button key={f.id} type="button" role="radio" aria-checked={prefs.felt === f.id} onClick={() => setPrefs({ felt: f.id })}>
              <i class="felt-sample" data-felt={f.id} />{f.label}
            </button>
          ))}
        </div>
      </section>
      <section class="block">
        <h2>Dos des cartes</h2>
        <div class="backs" role="radiogroup" aria-label="Dos des cartes">
          {BACKS.map((b) => {
            const locked = me.referrals < b.need
            return (
              <button key={b.id} type="button" role="radio" aria-checked={!locked && prefs.back === b.id} disabled={locked} onClick={() => setPrefs({ back: b.id })}>
                <span class="back-sample" data-back={b.id}><Back />{locked && <i><Icon name="lock" size={18} /></i>}</span>
                {b.label}<small>{locked ? `${b.need} filleul${b.need > 1 ? 's' : ''}` : ''}</small>
              </button>
            )
          })}
        </div>
      </section>
      <section class="block">
        <h2>Réglages</h2>
        <ul class="list">
          <li><span><b>Sons et vibrations</b></span><Switch label="Sons et vibrations" on={prefs.sound} onChange={(sound) => setPrefs({ sound })} /></li>
          <li>
            <span><b>Conseil pendant le jeu</b><small>Indique le meilleur coup selon les probabilités</small></span>
            <Switch label="Conseil pendant le jeu" on={prefs.advice} onChange={(advice) => setPrefs({ advice })} />
          </li>
          <li>
            <span><b>Mode turbo</b><small>Le croupier va deux fois plus vite, si toute la table le veut</small></span>
            <Switch label="Mode turbo" on={prefs.turbo} onChange={(turbo) => setPrefs({ turbo })} />
          </li>
          {pushPossible() && (
            <li>
              <span><b>Notifications</b><small>{pushBlocked() ? 'Bloquées dans les réglages du téléphone' : 'Ta roue, ou de quoi te refaire. Deux par jour au plus'}</small></span>
              <Switch label="Notifications" on={pushHere} onChange={(v) => void (v ? pushOn() : pushOff())} />
            </li>
          )}
          {on?.mail && (
            <li class="tap">
              <button type="button" onClick={() => setSheet('login')}>
                <span><b>Mail</b><small>{me.logins.length ? me.logins.join(', ') : 'Relie ton mail pour ne pas perdre tes jetons'}</small></span><Icon name="chevron" size={18} />
              </button>
            </li>
          )}
          <li class="tap">
            <button type="button" onClick={() => setSheet('backup')}>
              <span><b>Code de secours</b><small>Pour retrouver ton compte ailleurs</small></span><Icon name="chevron" size={18} />
            </button>
          </li>
        </ul>
      </section>
      <p class="fine">Jetons fictifs, sans aucune valeur. Figures des cartes : Dmitry Fomin (domaine public). Sons : Kenney (domaine public).</p>
      {sheet === 'edit' && <EditSheet onClose={() => setSheet(null)} />}
      {sheet === 'login' && (
        <Sheet title="Relier mon mail" onClose={() => setSheet(null)}>
          <div class="sheet-body">
            <p class="muted">Tu retrouveras ce compte et ses jetons sur n’importe quel téléphone.</p>
            <Login onTicket={async (t) => { await finish(t); setSheet(null) }} />
          </div>
        </Sheet>
      )}
      {sheet === 'backup' && <BackupSheet onClose={() => setSheet(null)} />}
    </>
  )
}
