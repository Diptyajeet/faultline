import type { Role } from '@faultline/shared'
import { signRoomToken } from '@faultline/shared'
import { realtime } from './config'

/** Where to connect and with what, or null when there is no realtime server. */
export async function roomPass(room: string, role: Role, person: { id: string; name: string }): Promise<{ url: string; token: string } | null> {
  const server = realtime()
  if (!server) return null
  const token = await signRoomToken({ room, role, user: person.id, name: person.name }, server.secret)
  return { url: `${server.url.replace(/^http/, 'ws')}/rooms/${room}`, token }
}

async function tellRoom(room: string, method: string, path: string, body?: string): Promise<void> {
  const server = realtime()
  if (!server) return
  const token = await signRoomToken({ room, role: 'server', user: 'web', name: '' }, server.secret)
  try {
    await fetch(`${server.url}/rooms/${room}${path}`, { method, body, headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000) })
  } catch (error) {
    // The change itself is done. At the latest after an hour the room asks everyone to renew.
    console.warn(`The room could not be told: ${String(error)}`)
  }
}

/** Everyone reconnects, which checks their role again. */
export const recheckRoles = (room: string): Promise<void> => tellRoom(room, 'POST', '/disconnect')
/** The document has its own copy of the title. */
export const renameRoom = (room: string, title: string): Promise<void> => tellRoom(room, 'PUT', '/title', title)
export const deleteRoom = (room: string): Promise<void> => tellRoom(room, 'DELETE', '')
