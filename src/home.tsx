import { useState } from 'preact/hooks'
import { cleanCode, DAILY_BONUS, MIN_BET, REFILL } from '../shared/protocol'
import { Face } from './cards'
import { createRoom, findRoom, tell, toast, useStore } from './store'
import { Avatar, Button, ChipDot, CodeInput, Count, fmt, Icon, Logo, Sheet } from './ui'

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
  const { me } = useStore()
  const [joining, setJoining] = useState(false)
  const [busy, setBusy] = useState(false)
  const create = async () => {
    setBusy(true)
    try {
      await createRoom()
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

      <section class="hero">
        <div class="fan" aria-hidden="true">
          <div><Face r="Q" s="h" /></div>
          <div><Face r="J" s="s" /></div>
          <div><Face r="A" s="h" /></div>
        </div>
        <Button class="big" busy={busy} onClick={create}>Ouvrir une table</Button>
        <Button class="big ghost" onClick={() => setJoining(true)}>Rejoindre avec un code</Button>
      </section>

      {me && me.chips < MIN_BET ? (
        <button type="button" class="row-card" onClick={() => tell({ t: 'refill' })}>
          <ChipDot />
          <span><b>Plus de jetons ?</b><small>On te remet {fmt(REFILL)} pour repartir</small></span>
          <em>Prendre</em>
        </button>
      ) : me?.dailyReady ? (
        <button type="button" class="row-card" onClick={() => tell({ t: 'daily' })}>
          <ChipDot />
          <span><b>Tes jetons du jour</b><small>{fmt(DAILY_BONUS)} offerts, chaque jour</small></span>
          <em>Prendre</em>
        </button>
      ) : null}

      <section class="block">
        <h2>En ligne</h2>
        {online.length ? (
          <ul class="list">
            {online.map((f) => (
              <li key={f.id}>
                <Avatar p={f} dot />
                <span><b>{f.name}</b><small>{f.room ? 'À une table' : 'Dans l’app'}</small></span>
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
      {joining && <JoinSheet onClose={() => setJoining(false)} />}
    </>
  )
}
