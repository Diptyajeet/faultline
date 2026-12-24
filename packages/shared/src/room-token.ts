import { z } from 'zod'
import { idSchema } from './schema'

export const ROLES = ['owner', 'editor', 'viewer'] as const
export type Role = (typeof ROLES)[number]
export const canWrite = (role: Role): boolean => role !== 'viewer'

/**
 * A room token says: this person may enter this room in this role, for the next
 * few minutes. The web server signs it and the realtime server checks it, so
 * the two never need to talk to each other to let somebody in.
 *
 * Form: base64url(JSON) + '.' + base64url(HMAC-SHA256 of the first part).
 */
const tokenSchema = z.strictObject({
  room: idSchema,
  user: z.string().min(1).max(80),
  name: z.string().max(80),
  /** 'server' is the web server itself: it may close connections and delete rooms. */
  role: z.enum([...ROLES, 'server']),
  /** Seconds since 1970. */
  expires: z.number().int(),
})
export type RoomToken = z.infer<typeof tokenSchema>
export const TOKEN_SECONDS = 120

const toBase64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
const fromBase64Url = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0))

const importKey = (secret: string, use: 'sign' | 'verify') =>
  crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [use])

export async function signRoomToken(claims: Omit<RoomToken, 'expires'>, secret: string, now = Date.now()): Promise<string> {
  const token: RoomToken = { ...claims, expires: Math.floor(now / 1000) + TOKEN_SECONDS }
  const body = toBase64Url(new TextEncoder().encode(JSON.stringify(token)))
  const signature = await crypto.subtle.sign('HMAC', await importKey(secret, 'sign'), new TextEncoder().encode(body))
  return `${body}.${toBase64Url(new Uint8Array(signature))}`
}

/** The claims, or null when the token is forged, damaged or too old. */
export async function verifyRoomToken(text: string, secret: string, now = Date.now()): Promise<RoomToken | null> {
  const [body, signature, ...rest] = text.split('.')
  if (!body || !signature || rest.length > 0 || text.length > 2000) return null
  try {
    // crypto.subtle.verify compares in constant time.
    const isReal = await crypto.subtle.verify('HMAC', await importKey(secret, 'verify'), fromBase64Url(signature), new TextEncoder().encode(body))
    if (!isReal) return null
    const token = tokenSchema.safeParse(JSON.parse(new TextDecoder().decode(fromBase64Url(body))))
    return token.success && token.data.expires * 1000 > now ? token.data : null
  } catch {
    return null
  }
}
