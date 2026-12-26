import { DurableObject } from 'cloudflare:workers'
import type { Env } from './index'
import { newVapid, type Vapid } from './push'

/** Garde la clé des notifications, dans un seul objet nommé « vapid ». Le nom de la classe est celui déjà en ligne. */
export class Login extends DurableObject<Env> {
  /** La clé se crée toute seule au premier usage et ne change plus. */
  async vapid(): Promise<Vapid> {
    const { kv } = this.ctx.storage
    const had = kv.get<Vapid>('vapid')
    if (had) return had
    const made = await newVapid()
    // Une autre demande a pu passer pendant la création.
    const now = kv.get<Vapid>('vapid')
    if (now) return now
    kv.put('vapid', made)
    return made
  }
}
