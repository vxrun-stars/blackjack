import { useEffect, useState } from 'preact/hooks'
import { BACKS, cleanCode, SPONSOR_GIFT, SPONSOR_HANDS, WELCOME_GIFT, type Person } from '../shared/protocol'
import { copy, findRoom, share, tell, toast, useStore } from './store'
import { Name } from './boss'
import { Back } from './cards'
import { Avatar, Button, ChipDot, CodeInput, fmt, Icon, Sheet } from './ui'

function FriendSheet({ f, onClose }: { f: Person; onClose: () => void }) {
  const [sure, setSure] = useState(false)
  return (
    <Sheet title={f.name} onClose={onClose}>
      <div class="sheet-body center">
        <Avatar p={f} size={84} dot={f.online} />
        <p class="balance"><ChipDot />{fmt(f.chips)}</p>
        {f.room && (
          <Button class="big" onClick={() => findRoom(f.room!).catch((e: Error) => toast(e.message, 'error'))}>Rejoindre sa table</Button>
        )}
        <Button class={`big ${sure ? 'danger' : 'ghost'}`} onClick={() => {
          if (!sure) return setSure(true)
          tell({ t: 'remove', id: f.id })
          onClose()
        }}>
          {sure ? 'Confirmer le retrait' : 'Retirer de mes amis'}
        </Button>
      </div>
    </Sheet>
  )
}

export const inviteFriend = (id: string) =>
  share(`Viens jouer au blackjack avec moi sur Banco, tu démarres avec ${WELCOME_GIFT} jetons en plus. Mon code : ${id}`, `${location.origin}/a/${id}`)

/** Parrainage : ce qu'on gagne, et où on en est. */
function Referral({ id, referred, referrals }: { id: string; referred: number; referrals: number }) {
  const tiers = BACKS.slice(1)
  const next = tiers.find((t) => t.need > referrals)
  const waiting = referred - referrals
  return (
    <section class="referral glass">
      <h2>Invite, vous gagnez tous les deux</h2>
      <p>
        <b>{fmt(SPONSOR_GIFT)}</b> jetons pour toi dès que ton ami a joué {SPONSOR_HANDS} mains, <b>{fmt(WELCOME_GIFT)}</b> pour lui à l’inscription.
      </p>
      <ol class="tiers">
        {tiers.map((t) => (
          <li key={t.id} class={referrals >= t.need ? 'done' : t === next ? 'next' : ''}>
            <span class="back-sample" data-back={t.id}><Back />{referrals >= t.need && <i><Icon name="check" size={18} /></i>}</span>
            <b>{t.need} ami{t.need > 1 ? 's' : ''}</b>
            <small>{t.bonus ? `+${fmt(t.bonus)}` : `Dos ${t.label}`}</small>
          </li>
        ))}
      </ol>
      <Button class="big hot" onClick={() => inviteFriend(id)}><Icon name="share" size={20} /> Inviter un ami</Button>
      <p class="fine">
        {referrals ? `${referrals} parrainage${referrals > 1 ? 's' : ''} validé${referrals > 1 ? 's' : ''}` : 'Aucun parrainage pour l’instant'}
        {waiting > 0 && `, ${waiting} ami${waiting > 1 ? 's' : ''} doi${waiting > 1 ? 'vent' : 't'} encore jouer`}
      </p>
    </section>
  )
}

export function Friends() {
  const { me, online } = useStore()
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [code, setCode] = useState('')
  useEffect(() => void (online && tell({ t: 'refresh' })), [online])
  if (!me) return <h1 class="title">Amis</h1>

  const ranked = [...me.friends, { ...me, online: true, room: null }].sort((a, b) => b.chips - a.chips)
  const selected = me.friends.find((f) => f.id === open)

  return (
    <>
      <header class="title-bar">
        <h1 class="title">Amis</h1>
        <button type="button" class="round" aria-label="Ajouter un ami" onClick={() => setAdding(true)}><Icon name="plus" /></button>
      </header>

      <Referral id={me.id} referred={me.referred} referrals={me.referrals} />

      <section class="mycode">
        <div>
          <small>Ton code ami</small>
          <button type="button" class="mono" onClick={() => copy(me.id, 'Code copié')}>{me.id}</button>
        </div>
        <Button class="small" onClick={() => copy(me.id, 'Code copié')}>
          <Icon name="copy" size={18} /> Copier
        </Button>
      </section>

      {!!me.incoming.length && (
        <section class="block">
          <h2>Demandes</h2>
          <ul class="list">
            {me.incoming.map((f) => (
              <li key={f.id}>
                <Avatar p={f} />
                <span><b><Name p={f} /></b><small>veut jouer avec toi</small></span>
                <button type="button" class="round" aria-label={`Refuser ${f.name}`} onClick={() => tell({ t: 'decline', id: f.id })}><Icon name="close" size={18} /></button>
                <button type="button" class="round solid" aria-label={`Accepter ${f.name}`} onClick={() => tell({ t: 'accept', id: f.id })}><Icon name="check" size={20} /></button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section class="block">
        <h2>Classement</h2>
        <ol class="list ranked">
          {ranked.map((f, i) => {
            const mine = f.id === me.id
            return (
              <li key={f.id}>
                <button type="button" disabled={mine} onClick={() => setOpen(f.id)}>
                  <i class="rank">{i + 1}</i>
                  <Avatar p={f} dot={f.online && !mine} />
                  <span><b><Name p={f}>{mine ? 'Toi' : f.name}</Name></b>{!mine && <small>{f.room ? 'À une table' : f.online ? 'En ligne' : 'Hors ligne'}</small>}</span>
                  <span class="balance small"><ChipDot />{fmt(f.chips)}</span>
                </button>
              </li>
            )
          })}
        </ol>
        {!me.friends.length && <p class="muted pad">Partage ton code, ou entre celui d’un ami avec le bouton +.</p>}
      </section>

      {!!me.outgoing.length && (
        <section class="block">
          <h2>En attente</h2>
          <ul class="list">
            {me.outgoing.map((f) => (
              <li key={f.id}>
                <Avatar p={f} />
                <span><b>{f.name}</b><small>n’a pas encore répondu</small></span>
                <Button class="small ghost" onClick={() => tell({ t: 'remove', id: f.id })}>Annuler</Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {adding && (
        <Sheet title="Ajouter un ami" onClose={() => setAdding(false)}>
          <form class="sheet-body" onSubmit={(e) => {
            e.preventDefault()
            if (code.length === 8 && tell({ t: 'add', id: code })) {
              setAdding(false)
              setCode('')
            }
          }}>
            <CodeInput length={8} value={code} label="Code ami" onInput={(v) => setCode(cleanCode(v.replace(/^.*\/a\//i, ''), 8))} />
            <Button type="submit" class="big" disabled={code.length < 8}>Envoyer la demande</Button>
          </form>
        </Sheet>
      )}
      {selected && <FriendSheet f={selected} onClose={() => setOpen(null)} />}
    </>
  )
}
