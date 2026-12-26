import type { PushSub } from '../shared/protocol'

/** Notifications Web Push (RFC 8291 pour le chiffrement, RFC 8292 pour l'identité du serveur). */

export interface Vapid {
  publicKey: string
  privateKey: JsonWebKey
}
/** L'appareil s'est désabonné : l'adresse ne servira plus. */
export class PushGone extends Error {}

const bytes = (s: string) => new TextEncoder().encode(s)
export const b64 = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
export const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const join = (...list: Uint8Array[]) => {
  const out = new Uint8Array(list.reduce((n, a) => n + a.length, 0))
  let at = 0
  for (const a of list) {
    out.set(a, at)
    at += a.length
  }
  return out
}

/** Seulement les services des navigateurs : l'adresse vient du client, elle ne doit pas nous envoyer n'importe où. */
export function pushAllowed(endpoint: string): boolean {
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return false
  }
  return (
    url.protocol === 'https:' && !url.port && endpoint.length < 1000 &&
    (url.hostname === 'fcm.googleapis.com' || /\.(push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/.test(url.hostname))
  )
}

export async function newVapid(): Promise<Vapid> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
  return {
    publicKey: b64((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer),
    privateKey: (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey,
  }
}

async function signJwt(claims: object, key: CryptoKey): Promise<string> {
  const body = `${b64(bytes(JSON.stringify({ alg: 'ES256', typ: 'JWT' })))}.${b64(bytes(JSON.stringify(claims)))}`
  return `${body}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, bytes(body)))}`
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number) {
  const key = await crypto.subtle.importKey('raw', ikm as BufferSource, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: info as BufferSource }, key, length * 8))
}

/** `fixed` ne sert qu'à vérifier le chiffrement contre l'exemple officiel. */
export async function encrypt(sub: PushSub, text: string, fixed?: { salt: Uint8Array; pair: CryptoKeyPair }): Promise<Uint8Array> {
  const curve = { name: 'ECDH', namedCurve: 'P-256' }
  const pair = fixed?.pair ?? ((await crypto.subtle.generateKey(curve, true, ['deriveBits'])) as CryptoKeyPair)
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const theirs = unb64(sub.p256dh)
  const ours = new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer)
  const peer = await crypto.subtle.importKey('raw', theirs, curve, false, [])
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: peer } as unknown as Parameters<typeof crypto.subtle.deriveBits>[0], pair.privateKey, 256))
  const ikm = await hkdf(unb64(sub.auth), shared, join(bytes('WebPush: info\0'), theirs, ours), 32)
  const cek = await hkdf(salt, ikm, bytes('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, ikm, bytes('Content-Encoding: nonce\0'), 12)
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, join(bytes(text), new Uint8Array([2])))
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, new Uint8Array(sealed))
}

export async function sendPush(sub: PushSub, message: { title: string; body: string }, vapid: Vapid, origin: string): Promise<void> {
  const key = await crypto.subtle.importKey('jwk', vapid.privateKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const token = await signJwt({ aud: new URL(sub.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: origin }, key)
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${token}, k=${vapid.publicKey}`,
      'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '14400', Urgency: 'normal', Topic: 'banco',
    },
    body: (await encrypt(sub, JSON.stringify(message))) as BodyInit,
  })
  if (res.status === 404 || res.status === 410) throw new PushGone()
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`)
}
