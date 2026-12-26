import '@fontsource-variable/bricolage-grotesque/index.css'
import { render } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { cleanCode } from '../shared/protocol'
import { Name } from './boss'
import { Friends } from './friends'
import { Home } from './home'
import { Install, needsInstall } from './install'
import { Profile } from './profile'
import { unlockSound } from './sound'
import { readPush } from './push'
import { findRoom, joinRoom, set, start, tell, toast, useStore } from './store'
import './styles.css'
import { Table } from './table'
import { Avatar, Button, followTouch, TabIcon, Toasts } from './ui'
import { Welcome } from './welcome'

/** Lien reçu : /t/CODE pour une table, /a/CODE pour un ami. */
function readLink() {
  const [, kind, raw = ''] = location.pathname.split('/')
  if (kind === 't') return { kind, code: cleanCode(raw, 5) } as const
  if (kind === 'a') return { kind, code: cleanCode(raw, 8) } as const
  return null
}

type Tab = 'play' | 'friends' | 'profile'
const TABS: { id: Tab; label: string }[] = [
  { id: 'play', label: 'Jouer' },
  { id: 'friends', label: 'Amis' },
  { id: 'profile', label: 'Profil' },
]

function App() {
  const s = useStore()
  const [link, setLink] = useState(readLink)
  const [gate, setGate] = useState(needsInstall)
  const [tab, setTab] = useState<Tab>('play')

  // Le compte du boss habille toute l'app en noir et or.
  useEffect(() => {
    document.documentElement.toggleAttribute('data-boss', !!s.me?.boss)
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', s.me?.boss ? '#0a0602' : '#070c1d')
  }, [s.me?.boss])

  const ready = !gate && !!s.account && s.online && !!s.me
  useEffect(() => {
    if (!ready || !link) return
    if (link.kind === 't') findRoom(link.code).catch((e: Error) => toast(e.message, 'error'))
    else if (!s.me!.friends.some((f) => f.id === link.code) && s.me!.id !== link.code) {
      tell({ t: 'add', id: link.code })
      setTab('friends')
    }
    history.replaceState(null, '', '/')
    setLink(null)
  }, [ready, link])

  if (gate) return <Install link={link} onSkip={() => setGate(false)} />
  if (!s.account) return <Welcome link={link} />
  if (s.room) return <Table />

  return (
    <div class="shell">
      <main key={tab} class="page">
        {tab === 'play' && <Home goFriends={() => setTab('friends')} />}
        {tab === 'friends' && <Friends />}
        {tab === 'profile' && <Profile />}
      </main>
      <nav class="tabs glass" aria-label="Navigation" style={{ '--i': TABS.findIndex((t) => t.id === tab) }}>
        <i class="lens" aria-hidden="true" />
        {TABS.map(({ id, label }) => (
          <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
            <TabIcon name={id} />
            {label}
            {id === 'play' && !!s.me && (s.me.wheelReady || s.me.missions.some((m) => !m.claimed && m.done >= m.goal)) && <b class="badge tiny" />}
            {id === 'friends' && !!s.me?.incoming.length && <b class="badge">{s.me.incoming.length}</b>}
          </button>
        ))}
      </nav>
    </div>
  )
}

function Invitation() {
  const { invite } = useStore()
  useEffect(() => {
    if (!invite) return
    const t = setTimeout(() => set({ invite: null }), 20_000)
    return () => clearTimeout(t)
  }, [invite])
  if (!invite) return null
  return (
    <div class="invitation glass" role="alertdialog" aria-label="Invitation">
      <Avatar p={invite.from} size={42} />
      <p>
        <strong><Name p={invite.from} /></strong> {invite.from.boss ? 'te défie en personne' : 't’invite à sa table'}
      </p>
      <Button class="small ghost" onClick={() => set({ invite: null })}>Non</Button>
      <Button class="small" onClick={() => joinRoom(invite.room)}>Venir</Button>
    </div>
  )
}

unlockSound()
followTouch()
start()
render(
  <>
    <App />
    <Invitation />
    <Toasts />
  </>,
  document.getElementById('app')!,
)

if ('serviceWorker' in navigator && import.meta.env.PROD) void navigator.serviceWorker.register('/sw.js').then(readPush)
