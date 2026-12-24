import type { Role } from '@faultline/shared'
import { Message, signRoomToken, SUBPROTOCOL } from '@faultline/shared'
import { exports } from 'cloudflare:workers'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import * as sync from 'y-protocols/sync'
import { expect, vi } from 'vitest'
import * as Y from 'yjs'

export const SECRET = 'only-for-tests'
export const ORIGIN = 'https://app.test'
/** Waits until something is true. The limit is long because slow computers run all test suites at once. */
export const waitFor = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 15_000 })

export const worker = (exports as unknown as { default: { fetch(input: string, init?: RequestInit): Promise<Response> } }).default

export async function knock(room: string, token: string, origin = ORIGIN): Promise<Response> {
  return worker.fetch(`https://realtime.test/rooms/${room}`, { headers: { Upgrade: 'websocket', Origin: origin, 'Sec-WebSocket-Protocol': `${SUBPROTOCOL}, ${token}` } })
}

/** A small stand-in for the browser's side of a connection. */
export class TestClient {
  readonly doc = new Y.Doc()
  readonly seen: { type: number; decoder: decoding.Decoder }[] = []
  closed: number | null = null

  private constructor(readonly socket: WebSocket) {
    socket.accept()
    socket.binaryType = 'arraybuffer'
    socket.addEventListener('message', ({ data }) => {
      if (typeof data === 'string') return
      const decoder = decoding.createDecoder(new Uint8Array(data as ArrayBuffer))
      const type = decoding.readVarUint(decoder)
      if (type !== Message.Sync) return void this.seen.push({ type, decoder })
      const encoder = encoding.createEncoder()
      encoding.writeVarUint(encoder, Message.Sync)
      sync.readSyncMessage(decoder, encoder, this.doc, this)
      if (encoding.length(encoder) > 1) this.send(encoding.toUint8Array(encoder))
    })
    socket.addEventListener('close', ({ code }) => void (this.closed = code))
    this.doc.on('update', (update: Uint8Array, origin) => origin !== this && this.closed === null && this.write(Message.Sync, (encoder) => sync.writeUpdate(encoder, update)))
    this.write(Message.Sync, (encoder) => sync.writeSyncStep1(encoder, this.doc))
  }

  static async join(room: string, role: Role = 'editor', user = 'someone', doc?: Uint8Array): Promise<TestClient> {
    const response = await knock(room, await signRoomToken({ room, user, name: user, role }, SECRET))
    expect(response.status).toBe(101)
    const client = new TestClient(response.webSocket!)
    if (doc) Y.applyUpdate(client.doc, doc)
    return client
  }

  get map(): Y.Map<unknown> {
    return this.doc.getMap('test')
  }

  write(type: number, write: (encoder: encoding.Encoder) => void): void {
    const encoder = encoding.createEncoder()
    encoding.writeVarUint(encoder, type)
    write(encoder)
    this.send(encoding.toUint8Array(encoder))
  }

  send(data: Uint8Array): void {
    if (this.closed === null) this.socket.send(data)
  }

  awareness(clientId: number, clock: number, state: unknown): void {
    this.write(Message.Awareness, (encoder) => {
      const inner = encoding.createEncoder()
      encoding.writeVarUint(inner, 1)
      encoding.writeVarUint(inner, clientId)
      encoding.writeVarUint(inner, clock)
      encoding.writeVarString(inner, JSON.stringify(state))
      encoding.writeVarUint8Array(encoder, encoding.toUint8Array(inner))
    })
  }

  /** Waits for an answer from the room, which proves that it handled everything sent before. */
  async settled(): Promise<void> {
    const count = (): number => this.seen.filter((each) => each.type === Message.Clock).length
    const before = count()
    this.write(Message.Clock, (encoder) => encoding.writeVarUint(encoder, 1))
    await waitFor(() => expect(count()).toBeGreaterThan(before))
  }

  /** Client ids of everyone whose cursor or name was received. */
  people(): Set<number> {
    const found = new Set<number>()
    for (const { type, decoder } of this.seen) {
      if (type !== Message.Awareness) continue
      const update = decoding.createDecoder(decoding.readVarUint8Array(decoding.clone(decoder)))
      for (let left = decoding.readVarUint(update); left > 0; left--) {
        found.add(decoding.readVarUint(update))
        decoding.readVarUint(update)
        decoding.readVarString(update)
      }
    }
    return found
  }

  count(type: number): number {
    return this.seen.filter((each) => each.type === type).length
  }
}
