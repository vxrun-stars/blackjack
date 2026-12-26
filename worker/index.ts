import { CODE_ALPHABET, cleanCode, COLORS, type Mode } from '../shared/protocol'
import { randomInt } from '../shared/engine'
import { authRoutes, enabled, readTicket, type AuthEnv, type Login } from './login'
import type { Player } from './player'
import type { Room } from './room'

export { Player } from './player'
export { Room } from './room'
export { Login } from './login'

export interface Env extends AuthEnv {
  LOGINS: DurableObjectNamespace<Login>
  PLAYERS: DurableObjectNamespace<Player>
  ROOMS: DurableObjectNamespace<Room>
  SIGNUP_LIMIT: RateLimit
  API_LIMIT: RateLimit
}

export const randomCode = (n: number) =>
  Array.from({ length: n }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')

export const cleanName = (s: unknown) =>
  String(s ?? '')
    .replace(/[\p{C}\s]+/gu, ' ')
    .trim()
    .slice(0, 14)
    .trim()

export const cleanColor = (s: unknown) => (COLORS.includes(String(s)) ? String(s) : COLORS[0]!)

export const fail = (status: number, error: string) => Response.json({ error }, { status })

/** Identifiants au format « id.secret ». Rend l'id si le secret est le bon. */
async function whoIs(credentials: string | null | undefined, env: Env) {
  const [id, secret] = (credentials ?? '').split('.')
  if (!id || !secret || cleanCode(id, 8) !== id || id.length !== 8) return null
  return env.PLAYERS.getByName(id).login(secret)
}

export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url)
    const parts = url.pathname.split('/').filter(Boolean)
    const ip = req.headers.get('CF-Connecting-IP') ?? 'local'

    if (parts[0] === 'ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return fail(426, 'WebSocket attendu')
      // Un site tiers ne doit pas pouvoir ouvrir de connexion au nom du joueur.
      const origin = req.headers.get('Origin')
      if (origin && new URL(origin).host !== url.host) return fail(403, 'Origine refusée')
      const protocols = (req.headers.get('Sec-WebSocket-Protocol') ?? '').split(',').map((s) => s.trim())
      const me = await whoIs(protocols[1], env)
      if (!me) return fail(401, 'Compte introuvable')
      if (parts[1] === 'me') return env.PLAYERS.getByName(me.id).fetch(req)
      if (parts[1] === 'room') {
        const code = cleanCode(parts[2] ?? '', 5)
        if (code.length !== 5) return fail(404, 'Table introuvable')
        const headers = new Headers(req.headers)
        headers.set('X-Banco-Player', encodeURIComponent(JSON.stringify(me)))
        return env.ROOMS.getByName(code).fetch(new Request(req, { headers }))
      }
      return fail(404, 'Introuvable')
    }

    if (parts[1] === 'signup' && req.method === 'POST') {
      if (!(await env.SIGNUP_LIMIT.limit({ key: ip })).success) return fail(429, 'Trop d’essais, attends une minute.')
      const body = (await req.json().catch(() => null)) as { name?: string; color?: string; invite?: string; ticket?: string } | null
      const name = cleanName(body?.name)
      if (name.length < 2) return fail(400, 'Choisis un pseudo d’au moins 2 lettres.')
      // Dès que les mails sont branchés, un compte ne se crée plus sans adresse vérifiée.
      const ticket = body?.ticket ? await readTicket(env, body.ticket) : null
      if (body?.ticket && !ticket) return fail(401, 'Ta connexion a expiré, recommence.')
      if (!ticket && enabled(env).mail) return fail(401, 'Connecte-toi d’abord.')
      // Le code d'invitation est celui d'un ami (8) ou d'une table (5) : c'est alors son hôte qui parraine.
      const invite = cleanCode(String(body?.invite ?? ''), 8)
      const sponsorId = invite.length === 5 ? await env.ROOMS.getByName(invite).host() : invite.length === 8 ? invite : null
      const sponsor = sponsorId ? await env.PLAYERS.getByName(sponsorId).peek() : null
      for (let i = 0; i < 5; i++) {
        const id = randomCode(8)
        const secret = await env.PLAYERS.getByName(id).create(id, name, cleanColor(body?.color), sponsor, ticket ? [ticket.email] : [])
        if (!secret) continue
        if (ticket) {
          const mine = await env.LOGINS.getByName(`mail:${ticket.email}`).claim(id)
          if (!mine) return fail(409, 'Cette adresse a déjà un compte. Reconnecte-toi.')
          await env.LOGINS.getByName(`ticket:${body!.ticket}`).drop()
        }
        const me = await env.PLAYERS.getByName(id).peek()
        if (sponsor && me) await env.PLAYERS.getByName(sponsor.id).sponsored(me)
        return Response.json({ id, secret, sponsor: sponsor?.name ?? null })
      }
      return fail(500, 'Impossible de créer le compte, réessaie.')
    }

    if (parts[1] === 'auth') {
      const r = await authRoutes(req, env, parts.slice(2), ip, () => whoIs(req.headers.get('Authorization'), env))
      return r ?? fail(404, 'Introuvable')
    }

    if (!(await env.API_LIMIT.limit({ key: ip })).success) return fail(429, 'Doucement ! Réessaie dans une minute.')

    if (parts[1] === 'login' && req.method === 'POST') {
      const me = await whoIs(req.headers.get('Authorization'), env)
      return me ? Response.json({ id: me.id }) : fail(401, 'Ce code ne correspond à aucun compte.')
    }

    if (parts[1] === 'push') return Response.json({ key: (await env.LOGINS.getByName('vapid').vapid()).publicKey })

    if (parts[1] === 'rooms') {
      if (req.method === 'POST') {
        const me = await whoIs(req.headers.get('Authorization'), env)
        if (!me) return fail(401, 'Compte introuvable')
        const body = (await req.json().catch(() => null)) as { mode?: Mode } | null
        const mode: Mode = body?.mode === 'duel' ? 'duel' : 'bot'
        for (let i = 0; i < 5; i++) {
          const code = randomCode(5)
          if (await env.ROOMS.getByName(code).open(code, mode)) return Response.json({ code })
        }
        return fail(500, 'Impossible d’ouvrir une table, réessaie.')
      }
      const code = cleanCode(parts[2] ?? '', 5)
      const info = code.length === 5 ? await env.ROOMS.getByName(code).info() : null
      return info ? Response.json(info) : fail(404, 'Aucune table avec ce code.')
    }

    return fail(404, 'Introuvable')
  },
} satisfies ExportedHandler<Env>
