import { DurableObject } from 'cloudflare:workers'
import { randomInt } from '../shared/engine'
import type { Person, Providers } from '../shared/protocol'
import { fail, randomCode, type Env } from './index'
import { newVapid, type Vapid } from './push'

/** La connexion par mail n'apparaît que si une adresse d'envoi est réglée (secret MAIL_FROM du Worker). */
export interface AuthEnv {
  EMAIL?: SendEmail
  MAIL_FROM?: string
}

export const enabled = (env: Env): Providers => ({ mail: !!(env.EMAIL && env.MAIL_FROM) })

const CODE_TTL = 10 * 60_000
const TICKET_TTL = 15 * 60_000
const HOUR = 3600_000

/** Une adresse vérifiée, en attente d'un compte. */
interface Ticket {
  email: string
  until: number
}

/**
 * Un objet par adresse (« mail:… »), qui retient à quel joueur elle appartient.
 * Sert aussi, sous d'autres noms, aux connexions en cours (« ticket:… ») et à la clé des notifications (« vapid »).
 */
export class Login extends DurableObject<Env> {
  private get kv() {
    return this.ctx.storage.kv
  }

  owner(): string | null {
    return this.kv.get<string>('player') ?? null
  }
  claim(player: string): boolean {
    const now = this.owner()
    if (!now) this.kv.put('player', player)
    return !now || now === player
  }

  /** Un code à 6 chiffres, ou le temps à attendre avant d'en redemander un. */
  newCode(): { code: string } | { wait: number } {
    const now = Date.now()
    const sent = (this.kv.get<number[]>('sent') ?? []).filter((t) => t > now - HOUR)
    if (sent.length && sent.at(-1)! > now - 45_000) return { wait: Math.ceil((sent.at(-1)! + 45_000 - now) / 1000) }
    if (sent.length >= 5) return { wait: Math.ceil((sent[0]! + HOUR - now) / 1000) }
    const code = String(randomInt(1_000_000)).padStart(6, '0')
    this.kv.put('sent', [...sent, now])
    this.kv.put('code', { code, until: now + CODE_TTL, tries: 0 })
    return { code }
  }
  checkCode(code: string): 'ok' | 'wrong' | 'dead' {
    const c = this.kv.get<{ code: string; until: number; tries: number }>('code')
    if (!c || c.until < Date.now() || c.tries >= 5) return 'dead'
    if (c.code !== code) {
      this.kv.put('code', { ...c, tries: c.tries + 1 })
      return 'wrong'
    }
    this.kv.delete('code')
    return 'ok'
  }

  async open(email: string): Promise<void> {
    this.kv.put('ticket', { email, until: Date.now() + TICKET_TTL })
    await this.ctx.storage.setAlarm(Date.now() + TICKET_TTL)
  }
  ticket(): Ticket | null {
    const t = this.kv.get<Ticket>('ticket')
    return t && t.until > Date.now() ? t : null
  }
  async drop(): Promise<void> {
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
  }
  override async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll()
  }

  /** La clé des notifications se crée toute seule au premier usage et ne change plus. */
  async vapid(): Promise<Vapid> {
    const had = this.kv.get<Vapid>('vapid')
    if (had) return had
    const made = await newVapid()
    // Une autre demande a pu passer pendant la création.
    const now = this.kv.get<Vapid>('vapid')
    if (now) return now
    this.kv.put('vapid', made)
    return made
  }
}

export async function readTicket(env: Env, id: string): Promise<Ticket | null> {
  return /^[A-Z0-9]{32}$/.test(String(id)) ? env.LOGINS.getByName(`ticket:${id}`).ticket() : null
}
async function newTicket(env: Env, email: string): Promise<string> {
  const id = randomCode(32)
  await env.LOGINS.getByName(`ticket:${id}`).open(email)
  return id
}

// ————— Routes /api/auth/… —————

export const cleanMail = (s: unknown) => {
  const m = String(s ?? '').trim().toLowerCase()
  return m.length <= 200 && /^[^\s@<>",;:]+@[^\s@<>",;:]+\.[^\s@<>",;:]{2,}$/.test(m) ? m : ''
}

export async function authRoutes(req: Request, env: Env, [what, step]: string[], ip: string, whoIs: () => Promise<Person | null>): Promise<Response | null> {
  const on = enabled(env)
  if (!what) return Response.json(on, { headers: { 'Cache-Control': 'no-store' } })
  if (!(await env.SIGNUP_LIMIT.limit({ key: `auth-${ip}` })).success) return fail(429, 'Trop d’essais, attends une minute.')

  if (req.method !== 'POST') return null
  const body = ((await req.json().catch(() => null)) ?? {}) as { email?: string; code?: string; ticket?: string }

  if (what === 'mail' && on.mail) {
    const email = cleanMail(body.email)
    if (!email) return fail(400, 'Cette adresse n’a pas l’air complète.')
    const login = env.LOGINS.getByName(`mail:${email}`)
    if (step === 'check') {
      const r = await login.checkCode(String(body.code ?? ''))
      if (r === 'dead') return fail(410, 'Ce code n’est plus valable. Demandes-en un autre.')
      if (r === 'wrong') return fail(401, 'Ce n’est pas le bon code.')
      return Response.json({ ticket: await newTicket(env, email) })
    }
    const r = await login.newCode()
    if ('wait' in r) return fail(429, r.wait > 60 ? 'Trop de codes demandés, réessaie dans une heure.' : `Un code vient de partir. Réessaie dans ${r.wait} s.`)
    try {
      await env.EMAIL!.send({
        from: { email: env.MAIL_FROM!, name: 'Banco' },
        to: email,
        subject: `${r.code} est ton code Banco`,
        text: `Ton code pour entrer dans Banco : ${r.code}\n\nIl marche pendant 10 minutes. Si tu n’as rien demandé, ignore ce mail.`,
        html: `<div style="font:16px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;color:#0b1230;max-width:420px;margin:0 auto;padding:24px"><p>Ton code pour entrer dans Banco :</p><p style="font-size:34px;font-weight:700;letter-spacing:6px;margin:16px 0">${r.code}</p><p style="color:#5a6480">Il marche pendant 10 minutes. Si tu n’as rien demandé, ignore ce mail.</p></div>`,
      })
    } catch (e) {
      console.error('mail', e)
      return fail(502, 'Le mail n’est pas parti. Réessaie dans un instant.')
    }
    return Response.json({ ok: true })
  }

  if (what === 'finish') {
    const t = await readTicket(env, body.ticket ?? '')
    if (!t) return fail(401, 'Ta connexion a expiré, recommence.')
    const login = env.LOGINS.getByName(`mail:${t.email}`)
    const drop = () => env.LOGINS.getByName(`ticket:${body.ticket}`).drop()
    const me = await whoIs()
    if (me) {
      // Déjà dans l'app : on relie l'adresse au compte ouvert.
      if (!(await login.claim(me.id))) return fail(409, 'Cette adresse est déjà celle d’un autre compte Banco.')
      await env.PLAYERS.getByName(me.id).linked(t.email)
      await drop()
      return Response.json({ linked: true })
    }
    const owner = await login.owner()
    if (!owner) return Response.json({ fresh: true })
    const account = await env.PLAYERS.getByName(owner).credentials()
    if (!account) return fail(404, 'Compte introuvable.')
    await drop()
    return Response.json(account)
  }
  return null
}

