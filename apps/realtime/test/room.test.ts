import { evictDurableObject, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { CloseCode, Message, newId, ROOM_LIMITS, signRoomToken } from '@faultline/shared'
import { describe, expect, test, vi } from 'vitest'
import * as Y from 'yjs'
import type { Env } from '../src/env'
import { isAllowedOrigin } from '../src/index'
import { knock, SECRET, TestClient, worker } from './client'

const stubOf = (room: string) => {
  const { ROOMS } = env as unknown as Env
  return ROOMS.get(ROOMS.idFromName(room))
}
const asServer = async (room: string, path: string, method: string, body?: string): Promise<Response> =>
  worker.fetch(`https://realtime.test/rooms/${room}${path}`, { method, body, headers: { Authorization: `Bearer ${await signRoomToken({ room, user: 'web', name: '', role: 'server' }, SECRET)}` } })

describe('entering', () => {
  const claims = { user: 'u', name: 'U', role: 'editor' as const }

  test('needs a valid token for this very room', async () => {
    const room = newId()
    expect((await knock(room, 'nonsense')).status).toBe(401)
    expect((await knock(room, await signRoomToken({ ...claims, room }, 'another secret'))).status).toBe(401)
    expect((await knock(room, await signRoomToken({ ...claims, room: newId() }, SECRET))).status).toBe(401)
    expect((await knock(room, await signRoomToken({ ...claims, room }, SECRET, Date.now() - 600_000))).status).toBe(401)
    expect((await knock(room, await signRoomToken({ ...claims, room, role: 'server' }, SECRET))).status).toBe(401)
    expect((await knock(room, await signRoomToken({ ...claims, room }, SECRET))).status).toBe(101)
  })

  test('needs a known origin', async () => {
    const room = newId()
    expect((await knock(room, await signRoomToken({ ...claims, room }, SECRET), 'https://evil.test')).status).toBe(403)
    expect(isAllowedOrigin('http://localhost:3000', 'http://localhost:*')).toBe(true)
    expect(isAllowedOrigin('http://localhost:3000.evil.test', 'http://localhost:*')).toBe(false)
    expect(isAllowedOrigin('http://localhost.evil.test', 'http://localhost:*')).toBe(false)
    expect(isAllowedOrigin(null, 'http://localhost:*')).toBe(false)
  })

  test('is refused when the room is full', async () => {
    const room = newId()
    await Promise.all(Array.from({ length: ROOM_LIMITS.people }, () => TestClient.join(room)))
    const late = await TestClient.join(room)
    await vi.waitFor(() => expect(late.closed).toBe(CloseCode.RoomFull))
  })
})

describe('the document', () => {
  test('reaches everyone in the room, also those who come later', async () => {
    const room = newId()
    const [a, b] = [await TestClient.join(room), await TestClient.join(room)]
    a.map.set('x', 1)
    await vi.waitFor(() => expect(b.map.get('x')).toBe(1))
    const c = await TestClient.join(room)
    await vi.waitFor(() => expect(c.map.get('x')).toBe(1))
    const elsewhere = await TestClient.join(newId())
    await elsewhere.settled()
    expect(elsewhere.map.size).toBe(0)
  })

  test('takes changes made offline and merges them', async () => {
    const room = newId()
    const a = await TestClient.join(room)
    a.map.set('shared', 'start')
    await a.settled()
    const offline = new Y.Doc()
    Y.applyUpdate(offline, Y.encodeStateAsUpdate(a.doc))
    offline.getMap('test').set('offline', true)
    a.map.set('online', true)
    const back = await TestClient.join(room, 'editor', 'b', Y.encodeStateAsUpdate(offline))
    await vi.waitFor(() => {
      expect(a.map.toJSON()).toEqual({ shared: 'start', offline: true, online: true })
      expect(back.map.toJSON()).toEqual(a.map.toJSON())
    })
  })

  test('does not change when a viewer writes', async () => {
    const room = newId()
    const editor = await TestClient.join(room)
    editor.map.set('x', 1)
    await editor.settled()
    const viewer = await TestClient.join(room, 'viewer')
    await vi.waitFor(() => expect(viewer.map.get('x')).toBe(1))
    viewer.map.set('x', 'changed by a viewer')
    await viewer.settled()
    await editor.settled()
    expect(editor.map.get('x')).toBe(1)
    const later = await TestClient.join(room)
    await vi.waitFor(() => expect(later.map.get('x')).toBe(1))
  })

  test('survives hibernation, and the open connections keep working', async () => {
    const room = newId()
    const [a, b] = [await TestClient.join(room), await TestClient.join(room)]
    a.map.set('x', 1)
    await vi.waitFor(() => expect(b.map.get('x')).toBe(1))
    await runInDurableObject(stubOf(room), (instance) => (instance as unknown as { save(): void }).save())
    await evictDurableObject(stubOf(room))
    b.map.set('y', 2)
    await vi.waitFor(() => expect(a.map.toJSON()).toEqual({ x: 1, y: 2 }))
    const c = await TestClient.join(room)
    await vi.waitFor(() => expect(c.map.toJSON()).toEqual({ x: 1, y: 2 }))
  })

  test('is merged into one row after many changes', async () => {
    const room = newId()
    const a = await TestClient.join(room)
    await a.settled()
    await runInDurableObject(stubOf(room), (instance, state) => {
      const inside = instance as unknown as { doc: Y.Doc; save(): void }
      for (let i = 0; i < 105; i++) {
        inside.doc.getMap('test').set('n', i)
        inside.save()
      }
      const [{ rows }] = state.storage.sql.exec<{ rows: number }>('SELECT count(*) AS rows FROM updates').toArray()
      expect(rows).toBeLessThan(10)
    })
    await evictDurableObject(stubOf(room))
    const b = await TestClient.join(room)
    await vi.waitFor(() => expect(b.map.get('n')).toBe(104))
  })
})

describe('presence', () => {
  const state = { user: { id: 'ada', name: 'ada' } }

  test('is passed on, asked for when somebody comes, and removed when they leave', async () => {
    const room = newId()
    const ada = await TestClient.join(room, 'viewer', 'ada')
    ada.awareness(11, 1, state)
    await ada.settled()
    const bob = await TestClient.join(room, 'editor', 'bob')
    await vi.waitFor(() => expect(ada.count(Message.Hello)).toBe(1))
    ada.awareness(11, 2, state)
    await vi.waitFor(() => expect([...bob.people()]).toEqual([11]))
    ada.socket.close(1000)
    await vi.waitFor(() => expect(bob.count(Message.Left)).toBe(1))
  })

  test('cannot be faked for somebody else', async () => {
    const room = newId()
    const [ada, eve] = [await TestClient.join(room, 'editor', 'ada'), await TestClient.join(room, 'editor', 'eve')]
    ada.awareness(11, 1, state)
    await vi.waitFor(() => expect([...eve.people()]).toEqual([11]))
    eve.awareness(11, 5, { user: { id: 'eve', name: 'eve' } })
    eve.awareness(12, 1, state)
    // This one is allowed. When it arrives, the faked ones before it would have arrived too.
    eve.awareness(13, 1, { user: { id: 'eve', name: 'eve' } })
    await vi.waitFor(() => expect(ada.people().has(13)).toBe(true))
    expect([...ada.people()].sort()).toEqual([11, 13])
    expect(ada.seen.filter(({ type, decoder }) => type === Message.Awareness && new TextDecoder().decode(decoder.arr).includes('eve'))).toHaveLength(1)
  })
})

test('a new title from the dashboard reaches everyone', async () => {
  const room = newId()
  const a = await TestClient.join(room)
  expect((await asServer(room, '/title', 'PUT', '  ')).status).toBe(400)
  expect((await asServer(room, '/title', 'PUT', 'Bookshop')).status).toBe(204)
  await vi.waitFor(() => expect(a.doc.getMap('meta').get('title')).toBe('Bookshop'))
})

test('a new title wins, even if the room did not have the document yet', async () => {
  const room = newId()
  await asServer(room, '/title', 'PUT', 'Bookshop')
  // Somebody comes with a document that has its own title. Neither side knew about the other.
  const doc = new Y.Doc()
  doc.clientID = 4_290_000_000
  doc.getMap('meta').set('title', 'Online shop')
  doc.getMap('meta').set('title', 'Online shop 2')
  const a = await TestClient.join(room, 'editor', 'someone', Y.encodeStateAsUpdate(doc))
  const b = await TestClient.join(room)
  await vi.waitFor(() => expect([a, b].map((client) => client.doc.getMap('meta').get('title'))).toEqual(['Bookshop', 'Bookshop']))
})

describe('protection', () => {
  test('closes on nonsense, floods and very large messages', async () => {
    const room = newId()
    const [nonsense, flood, large] = [await TestClient.join(room), await TestClient.join(room), await TestClient.join(room)]
    nonsense.send(new Uint8Array([0, 2, 250, 250, 1]))
    await vi.waitFor(() => expect(nonsense.closed).toBe(CloseCode.BadMessage))
    for (let i = 0; i < ROOM_LIMITS.burst * 2; i++) flood.send(new Uint8Array([Message.Clock, 1]))
    await vi.waitFor(() => expect(flood.closed).toBe(CloseCode.TooFast), 10_000)
    large.send(new Uint8Array(ROOM_LIMITS.messageBytes + 1))
    await vi.waitFor(() => expect(large.closed).toBe(CloseCode.TooLarge))
  })

  test('the web server can make everyone reconnect, and delete a room', async () => {
    const room = newId()
    const a = await TestClient.join(room)
    a.map.set('x', 1)
    await a.settled()
    expect((await worker.fetch(`https://realtime.test/rooms/${room}/disconnect`, { method: 'POST' })).status).toBe(401)
    const editor = await signRoomToken({ room, user: 'u', name: 'U', role: 'owner' }, SECRET)
    expect((await worker.fetch(`https://realtime.test/rooms/${room}`, { method: 'DELETE', headers: { Authorization: `Bearer ${editor}` } })).status).toBe(401)
    expect((await asServer(room, '/disconnect', 'POST')).status).toBe(204)
    await vi.waitFor(() => expect(a.closed).toBe(CloseCode.Renew))
    await asServer(room, '', 'DELETE')
    const b = await TestClient.join(room)
    await b.settled()
    expect(b.map.size).toBe(0)
  })
})
