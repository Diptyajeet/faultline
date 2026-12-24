import { idSchema, nameSchema, SUBPROTOCOL, verifyRoomToken } from '@faultline/shared'
import type { Env } from './env'

export { Room } from './room'

/**
 * The door of the realtime server. It checks who is asking before a room is
 * woken up, so strangers cannot use up the daily limits of the rooms.
 *
 * GET    /rooms/:id             opens a WebSocket (browsers)
 * POST   /rooms/:id/disconnect  closes all connections, so roles are checked again (web server)
 * PUT    /rooms/:id/title       renames the design (web server)
 * DELETE /rooms/:id             deletes the room (web server)
 */
export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (pathname === '/health') return new Response('ok')
    const [, collection, id, action] = pathname.split('/')
    if (collection !== 'rooms' || !idSchema.safeParse(id).success) return new Response('Not found', { status: 404 })
    if (!env.ROOM_SECRET) return new Response('ROOM_SECRET is not set', { status: 503 })
    const room = env.ROOMS.get(env.ROOMS.idFromName(id))

    if (request.headers.get('Upgrade') === 'websocket') {
      if (!isAllowedOrigin(request.headers.get('Origin'), env.ALLOWED_ORIGINS)) return new Response('Wrong origin', { status: 403 })
      const [protocol, text] = (request.headers.get('Sec-WebSocket-Protocol') ?? '').split(',').map((part) => part.trim())
      const token = protocol === SUBPROTOCOL && text ? await verifyRoomToken(text, env.ROOM_SECRET) : null
      if (!token || token.room !== id || token.role === 'server') return new Response('Not allowed', { status: 401 })
      return room.fetch('https://room/connect', { headers: { Upgrade: 'websocket', 'X-Visitor': encodeURIComponent(JSON.stringify({ role: token.role, user: token.user, name: token.name })) } })
    }

    const token = await verifyRoomToken(request.headers.get('Authorization')?.replace('Bearer ', '') ?? '', env.ROOM_SECRET)
    if (token?.room !== id || token.role !== 'server') return new Response('Not allowed', { status: 401 })
    if (request.method === 'POST' && action === 'disconnect') await room.disconnectAll()
    else if (request.method === 'PUT' && action === 'title') {
      const title = nameSchema.safeParse(await request.text())
      if (!title.success) return new Response('Not a title', { status: 400 })
      await room.setTitle(title.data)
    } else if (request.method === 'DELETE' && !action) await room.deleteEverything()
    else return new Response('Not found', { status: 404 })
    return new Response(null, { status: 204 })
  },
} satisfies ExportedHandler<Env>

export function isAllowedOrigin(origin: string | null, allowed: string): boolean {
  if (!origin) return false
  return allowed.split(',').map((each) => each.trim()).some((each) =>
    each.endsWith(':*') ? origin === each.slice(0, -2) || (origin.startsWith(each.slice(0, -1)) && /^\d+$/.test(origin.slice(each.length - 1))) : origin === each)
}
