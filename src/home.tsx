import { useState } from 'preact/hooks'
import { cleanCode, MIN_BET, SPONSOR_GIFT, type Mode } from '../shared/protocol'
import { Name } from './boss'
import { Face } from './cards'
import { inviteFriend } from './friends'
import { BackupSheet } from './profile'
import { Rewards } from './rewards'
import { createRoom, findRoom, setPrefs, toast, useStore } from './store'
import { Avatar, BotIcon, Button, ChipDot, CodeInput, Count, fmt, Icon, Logo, Sheet } from './ui'

export function JoinSheet({ onClose }: { onClose: () => void }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async (c: string) => {
    if (c.length !== 5 || busy) return
    setBusy(true)
    try {
      await findRoom(c)
    } catch (e) {
      toast((e as Error).message, 'error')
      setBusy(false)
      setCode('')
    }
  }
  return (
    <Sheet title="Rejoindre une table" onClose={onClose}>
      <form class="sheet-body" onSubmit={(e) => { e.preventDefault(); void go(code) }}>
        <CodeInput length={5} value={code} label="Code de la table" onInput={(v) => {
          const c = cleanCode(v.replace(/^.*\/t\//i, ''), 5)
          setCode(c)
          if (c.length === 5) void go(c)
        }} />
        <Button type="submit" class="big" busy={busy} disabled={code.length < 5}>Rejoindre</Button>
      </form>
    </Sheet>
  )
}

export function Home({ goFriends }: { goFriends: () => void }) {
  const { me, prefs } = useStore()
  const [backup, setBackup] = useState(false)
  const [joining, setJoining] = useState(false)
  const [busy, setBusy] = useState(false)
  const create = async (mode: Mode) => {
    if (busy) return
    setBusy(true)
    try {
      await createRoom(mode)
    } catch (e) {
      toast((e as Error).message, 'error')
      setBusy(false)
    }
  }
  const online = me?.friends.filter((f) => f.online) ?? []

  return (
    <>
      <header class="home-bar">
        <span class="wordmark"><Logo size={24} /> Banco</span>
        <span class="balance"><ChipDot />{me ? <Count value={me.chips} /> : '…'}</span>
      </header>

      {me && me.chips < MIN_BET && <Rewards />}

      <section class="hero">
        <div class="fan" aria-hidden="true">
          {me?.boss && <i class="halo" />}
          <div><Face r={me?.boss ? 'A' : 'Q'} s={me?.boss ? 's' : 'h'} /></div>
          {me?.boss ? <img src="/boss/buste-1.webp" alt="" /> : <div><Face r="J" s="s" /></div>}
          <div><Face r={me?.boss ? 'K' : 'A'} s={me?.boss ? 's' : 'h'} /></div>
        </div>
        <h1>{me?.boss ? 'Qui ose te défier ?' : 'Qui est en face ?'}</h1>
        <div class="choices" aria-busy={busy}>
          <button type="button" class="choice glass" onClick={() => create('bot')}>
            <i><BotIcon size={26} /></i><b>Le bot</b><small>Tout de suite, seul ou avec des amis à côté</small>
          </button>
          <button type="button" class="choice glass" onClick={() => create('duel')}>
            <i class="duo"><Icon name="friends" size={26} /></i><b>Un ami</b><small>En duel, chacun tient la banque à son tour</small>
          </button>
        </div>
        <Button class="big ghost" onClick={() => setJoining(true)}>Rejoindre avec un code</Button>
      </section>

      {me && me.chips >= MIN_BET && <Rewards />}

      {me && (
        <button type="button" class="row-card gift" onClick={() => inviteFriend(me.id)}>
          <Icon name="friends" size={28} />
          <span><b>Parraine un ami</b><small>{fmt(SPONSOR_GIFT)} jetons pour toi, et des dos de cartes à débloquer</small></span>
          <em>Inviter</em>
        </button>
      )}

      {me && me.stats.hands >= 10 && !prefs.codeAsked && (
        <div class="row-card ask">
          <Icon name="lock" size={26} />
          <span><b>Garde ton compte</b><small>Note ton code, en cas de nouveau téléphone.</small></span>
          <button type="button" class="link" onClick={() => setPrefs({ codeAsked: true })}>Non</button>
          <Button class="small" onClick={() => setBackup(true)}>Voir</Button>
        </div>
      )}

      <section class="block">
        <h2>En ligne</h2>
        {online.length ? (
          <ul class="list">
            {online.map((f) => (
              <li key={f.id}>
                <Avatar p={f} dot />
                <span><b><Name p={f} /></b><small>{f.room ? 'À une table' : 'Dans l’app'}</small></span>
                {f.room && (
                  <Button class="small" onClick={() => findRoom(f.room!).catch((e: Error) => toast(e.message, 'error'))}>Rejoindre</Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <button type="button" class="empty" onClick={goFriends}>
            {me?.friends.length ? 'Aucun ami en ligne pour l’instant.' : 'C’est plus drôle à plusieurs. Ajoute tes amis.'}
            <Icon name="chevron" size={18} />
          </button>
        )}
      </section>
      {backup && <BackupSheet onClose={() => setBackup(false)} />}
      {joining && <JoinSheet onClose={() => setJoining(false)} />}
    </>
  )
}
