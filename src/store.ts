import { useEffect, useReducer } from 'preact/hooks'
import type { Action } from '../shared/engine'
import type { Back, ChatLine, MeIn, MeOut, MeView, Mode, Person, Providers, RoomIn, RoomOut, TableView } from '../shared/protocol'
import { WELCOME_GIFT } from '../shared/protocol'
import { play } from './sound'

export interface Prefs {
  sound: boolean
  advice: boolean
  felt: 'nuit' | 'vert' | 'bleu' | 'bordeaux' | 'ardoise'
  turbo: boolean
  back: Back
  /** On n'a proposé les notifications qu'une fois. */
  pushAsked: boolean
}

export interface Toast {
  n: number
  text: string
  tone?: 'ok' | 'error'
}

interface State {
  account: { id: string; secret: string } | null
  me: MeView | null
  online: boolean
  room: string | null
  table: TableView | null
  /** Heure locale à laquelle la dernière vue de la table est arrivée. */
  tableAt: number
  roomOnline: boolean
  chat: ChatLine[]
  unread: number
  chatOpen: boolean
  reactions: { n: number; id: string; e: string }[]
  invite: { from: Person; room: string } | null
  toasts: Toast[]
  prefs: Prefs
  spin: { slot: number } | null
  answered: { right: boolean; best: Action; gain: number | null } | null
  pushHere: boolean
}

const load = <T,>(key: string, fallback: T): T => {
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(key) ?? 'null') } as T
  } catch {
    return fallback
  }
}

const saved = localStorage.getItem('banco.account')
export const state: State = {
  account: saved ? JSON.parse(saved) : null,
  me: null,
  online: false,
  room: null,
  table: null,
  tableAt: 0,
  roomOnline: false,
  chat: [],
  unread: 0,
  chatOpen: false,
  reactions: [],
  invite: null,
  toasts: [],
  spin: null,
  answered: null,
  pushHere: false,
  prefs: load<Prefs>('banco.prefs', { sound: true, advice: false, felt: 'nuit', turbo: false, back: 'rouge', pushAsked: false }),
}

const listeners = new Set<() => void>()
export function set(patch: Partial<State>) {
  Object.assign(state, patch)
  listeners.forEach((f) => f())
}
export function useStore(): State {
  const [, tick] = useReducer((x: number) => x + 1, 0)
  useEffect(() => {
    const f = () => tick(0)
    listeners.add(f)
    return () => void listeners.delete(f)
  }, [])
  return state
}

export function setPrefs(p: Partial<Prefs>) {
  set({ prefs: { ...state.prefs, ...p } })
  localStorage.setItem('banco.prefs', JSON.stringify(state.prefs))
}

let serial = 0
export function toast(text: string, tone?: 'ok' | 'error') {
  const n = ++serial
  set({ toasts: [...state.toasts.filter((t) => t.text !== text), { n, text, tone }].slice(-2) })
  setTimeout(() => set({ toasts: state.toasts.filter((t) => t.n !== n) }), 3200)
}

// ————— Requêtes —————

const credentials = () => (state.account ? `${state.account.id}.${state.account.secret}` : '')

export async function api<T>(path: string, method = 'GET', body?: unknown, auth = credentials()): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api/${path}`, {
      method,
      headers: { Authorization: auth, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new Error('Pas de connexion. Vérifie ton réseau.')
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) throw new Error(data.error ?? 'Quelque chose a coincé, réessaie.')
  return data
}

function enter(account: { id: string; secret: string }) {
  localStorage.setItem('banco.account', JSON.stringify(account))
  // Demande au navigateur de ne pas effacer le compte s'il manque de place.
  void navigator.storage?.persist?.()
  set({ account })
  meSocket.open('me')
}

export async function signup(name: string, color: string, invite: string, ticket?: string) {
  const { sponsor, ...account } = await api<{ id: string; secret: string; sponsor: string | null }>('signup', 'POST', { name, color, invite, ticket })
  enter(account)
  if (sponsor) toast(`${sponsor} t’offre ${WELCOME_GIFT} jetons de bienvenue`, 'ok')
}

export const providers = () => api<Providers>('auth')
export const mailCode = (email: string) => api('auth/mail', 'POST', { email })
export const checkMail = async (email: string, code: string) => (await api<{ ticket: string }>('auth/mail/check', 'POST', { email, code })).ticket

/** Échange une connexion vérifiée : entre dans le compte, le relie à celui déjà ouvert, ou dit qu'il est à créer. */
export async function finish(ticket: string): Promise<'fresh' | 'in'> {
  const r = await api<{ fresh?: true; linked?: string; id: string; secret: string }>('auth/finish', 'POST', { ticket })
  if (r.fresh) return 'fresh'
  if (r.linked) toast('C’est relié à ton compte.', 'ok')
  else enter({ id: r.id, secret: r.secret })
  return 'in'
}

export async function recover(code: string) {
  const c = code.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (c.length !== 24) throw new Error('Le code de secours fait 24 caractères.')
  const account = { id: c.slice(0, 8), secret: c.slice(8) }
  await api('login', 'POST', undefined, `${account.id}.${account.secret}`)
  enter(account)
}

export function logout() {
  leaveRoom()
  meSocket.close()
  localStorage.removeItem('banco.account')
  set({ account: null, me: null })
}

export const createRoom = async (mode: Mode) => joinRoom((await api<{ code: string }>('rooms', 'POST', { mode })).code)
export async function findRoom(code: string) {
  const r = await api<{ code: string; full: boolean }>(`rooms/${code}`)
  if (r.full && state.me?.id && r.code !== state.room) throw new Error('Cette table est complète.')
  joinRoom(r.code)
}

// ————— Connexions temps réel —————

class Live<In, Out> {
  private ws: WebSocket | null = null
  private path: string | null = null
  private tries = 0
  private timer = 0
  private lastSeen = 0

  constructor(
    private onMessage: (m: Out) => void,
    private onStatus: (up: boolean) => void,
    private onEnd: (code: number, reason: string) => void,
  ) {
    setInterval(() => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return
      // Le téléphone a pu changer de réseau sans prévenir : sans réponse, on repart à neuf.
      if (Date.now() - this.lastSeen > 45_000) return this.retry()
      this.ws.send('ping')
    }, 15_000)
    const wake = () => {
      if (document.visibilityState !== 'visible' || !this.path) return
      if (!this.ws || this.ws.readyState > 1) this.retry()
      else if (this.ws.readyState === 1) this.ws.send('ping')
    }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
  }

  open(path: string) {
    if (this.path === path && this.ws && this.ws.readyState <= 1) return
    this.close()
    this.path = path
    this.tries = 0
    this.connect()
  }

  close() {
    this.path = null
    clearTimeout(this.timer)
    const ws = this.ws
    this.ws = null
    ws?.close()
  }

  send(m: In): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) {
      toast('Reconnexion en cours…')
      return false
    }
    this.ws.send(JSON.stringify(m))
    return true
  }

  private retry() {
    const ws = this.ws
    this.ws = null
    ws?.close()
    clearTimeout(this.timer)
    this.connect()
  }

  private connect() {
    if (!this.path) return
    const url = `${location.origin.replace(/^http/, 'ws')}/ws/${this.path}`
    const ws = new WebSocket(url, ['banco', credentials()])
    this.ws = ws
    ws.onopen = () => {
      if (ws !== this.ws) return
      this.tries = 0
      this.lastSeen = Date.now()
      this.onStatus(true)
    }
    ws.onmessage = (e) => {
      if (ws !== this.ws) return
      this.lastSeen = Date.now()
      if (e.data !== 'pong') this.onMessage(JSON.parse(e.data))
    }
    ws.onclose = (e) => {
      if (ws !== this.ws) return
      this.onStatus(false)
      this.ws = null
      if (e.code >= 4000) {
        this.path = null
        return this.onEnd(e.code, e.reason)
      }
      this.tries++
      if (this.tries === 3) void checkAccount()
      this.timer = window.setTimeout(() => this.connect(), Math.min(8000, 300 * 2 ** this.tries) * (0.7 + Math.random() * 0.6))
    }
  }
}

async function checkAccount() {
  const res = await fetch('/api/login', { method: 'POST', headers: { Authorization: credentials() } }).catch(() => null)
  if (res?.status === 401) {
    logout()
    toast('Ce compte n’existe plus.', 'error')
  }
}

let spinning = false
let held: MeView | null = null
const meSocket = new Live<MeIn, MeOut>(
  (m) => {
    // Le solde ne bouge qu'une fois la roue arrêtée.
    if (m.t === 'me') spinning ? (held = m.me) : set({ me: m.me })
    if (m.t === 'spun') {
      spinning = true
      set({ spin: { slot: m.slot } })
      setTimeout(() => {
        spinning = false
        if (held && state.account) set({ me: held })
        held = null
      }, 4700)
    }
    if (m.t === 'answered') set({ answered: { right: m.right, best: m.best, gain: m.gain } })
    if (m.t === 'toast') toast(m.text, m.tone)
    if (m.t === 'invited' && m.room !== state.room) {
      set({ invite: { from: m.from, room: m.room } })
      play('notify')
    }
  },
  (online) => set({ online }),
  () => {},
)

const roomSocket = new Live<RoomIn, RoomOut>(
  (m) => {
    if (m.t === 'table') set({ table: m.table, tableAt: performance.now() })
    if (m.t === 'toast') toast(m.text, m.tone)
    if (m.t === 'chat') {
      if (m.reset) return set({ chat: m.lines })
      const fromOthers = m.lines.filter((l) => l.id && l.id !== state.me?.id).length
      if (fromOthers && !state.chatOpen) play('message')
      set({
        chat: [...state.chat, ...m.lines].slice(-60),
        unread: state.chatOpen ? 0 : state.unread + fromOthers,
      })
    }
    if (m.t === 'react') {
      const n = ++serial
      set({ reactions: [...state.reactions, { n, id: m.id, e: m.e }] })
      setTimeout(() => set({ reactions: state.reactions.filter((r) => r.n !== n) }), 1800)
    }
  },
  (roomOnline) => {
    set({ roomOnline })
    if (roomOnline && state.prefs.turbo) act({ t: 'turbo', on: true })
  },
  (code, reason) => {
    if (code !== 4000) toast(code === 4001 ? 'La table est ouverte sur un autre appareil.' : reason, 'error')
    closeTable()
  },
)

function closeTable() {
  sessionStorage.removeItem('banco.room')
  set({ room: null, table: null, chat: [], unread: 0, chatOpen: false, reactions: [], roomOnline: false })
}

export function joinRoom(code: string) {
  if (state.room && state.room !== code) leaveRoom()
  sessionStorage.setItem('banco.room', code)
  set({ room: code, table: null, chat: [], unread: 0, invite: null })
  roomSocket.open(`room/${code}`)
}

export function leaveRoom() {
  if (!state.room) return
  if (state.roomOnline) roomSocket.send({ t: 'leave' })
  // Laisse partir le message avant de fermer.
  const { room } = state
  setTimeout(() => state.room === null && roomSocket.close(), 400)
  if (room) closeTable()
}

export const tell = (m: MeIn) => meSocket.send(m)
export const act = (m: RoomIn) => roomSocket.send(m)

export function start() {
  if (!state.account) return
  meSocket.open('me')
  const room = sessionStorage.getItem('banco.room')
  if (room) joinRoom(room)
}

// ————— Partage —————

export async function share(text: string, url: string) {
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Banco', text, url })
      return
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
    }
  }
  await copy(`${text} ${url}`, 'Lien copié')
}

export async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast(done, 'ok')
  } catch {
    toast('Impossible de copier ici.', 'error')
  }
}
