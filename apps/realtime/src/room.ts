import { DurableObject } from 'cloudflare:workers'
import type { Role } from '@faultline/shared'
import { canWrite, CloseCode, Message, PING, PONG, ROOM_LIMITS, SUBPROTOCOL } from '@faultline/shared'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import * as sync from 'y-protocols/sync'
import * as Y from 'yjs'
import type { Env } from './env'
import { RoomStorage } from './storage'

/** What the room knows about a connection. It is stored with the socket, so it survives hibernation. */
type Visitor = {
  role: Role
  user: string
  name: string
  /** The connection must be renewed after this moment. */
  until: number
  /** The Yjs client id this person speaks for. Fixed by their first awareness message. */
  clientId?: number
}

/** Changes are saved together once a second. If the room dies before that, clients send them again. */
const SAVE_DELAY_MS = 1000
/**
 * Cursors are collected for this long and passed on together. One by one, 25
 * people who move 15 times a second would cause 9000 messages a second.
 */
const PRESENCE_DELAY_MS = 40

/**
 * When two sides set the same value without knowing of each other, Yjs keeps the
 * one with the higher client id. The room only writes titles from the dashboard,
 * and those must win over a title in an older copy, so its ids are from the top.
 */
const FIRST_ROOM_CLIENT_ID = 2 ** 32 - 2 ** 20

/**
 * One shared design. The room keeps the document, passes changes on, and
 * refuses those of viewers. It does not run or understand the simulation.
 *
 * While nobody sends anything the object hibernates: it leaves memory, the
 * sockets stay open, and no time is billed. So everything important is either in
 * SQLite or attached to a socket.
 */
export class Room extends DurableObject<Env> {
  private doc!: Y.Doc
  private saved!: RoomStorage
  private unsaved: Uint8Array[] = []
  private saveTimer: ReturnType<typeof setTimeout> | null = null
  /** The newest awareness of everyone who moved since the last round, by client id. */
  private moved = new Map<number, Uint8Array>()
  private presenceTimer: ReturnType<typeof setTimeout> | null = null
  private readonly allowance = new Map<WebSocket, { left: number; at: number }>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.open()
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG))
  }

  private open(): void {
    this.doc = new Y.Doc()
    this.doc.clientID = FIRST_ROOM_CLIENT_ID + Math.floor(Math.random() * (2 ** 32 - FIRST_ROOM_CLIENT_ID))
    this.saved = new RoomStorage(this.ctx.storage)
    this.saved.load(this.doc)
    this.doc.on('update', this.onDocumentChange)
  }

  // --- Called by the Worker ------------------------------------------------------

  override fetch(request: Request): Response {
    const claims = JSON.parse(decodeURIComponent(request.headers.get('X-Visitor')!)) as Pick<Visitor, 'role' | 'user' | 'name'>
    const [client, server] = Object.values(new WebSocketPair())
    const isFull = this.ctx.getWebSockets().length >= ROOM_LIMITS.people
    this.ctx.acceptWebSocket(server)
    if (isFull) server.close(CloseCode.RoomFull, 'The room is full')
    else {
      server.serializeAttachment({ ...claims, until: Date.now() + ROOM_LIMITS.visitMs } satisfies Visitor)
      // Ask for what the newcomer has and we lack. They ask us the same.
      if (canWrite(claims.role)) server.send(message(Message.Sync, (encoder) => sync.writeSyncStep1(encoder, this.doc)))
      this.broadcast(message(Message.Hello), server)
    }
    return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': SUBPROTOCOL } })
  }

  /** Makes everyone ask for a new token, for example after a role changed. */
  disconnectAll(): void {
    for (const socket of this.ctx.getWebSockets()) socket.close(CloseCode.Renew, 'Please connect again')
  }

  setTitle(title: string): void {
    this.doc.getMap('meta').set('title', title)
  }

  async deleteEverything(): Promise<void> {
    for (const socket of this.ctx.getWebSockets()) socket.close(CloseCode.RoomDeleted, 'This design was deleted')
    this.forgetUnsaved()
    await this.ctx.storage.deleteAll()
    // The next visitor must find an empty room and not what is still in memory.
    this.doc.destroy()
    this.open()
  }

  // --- Called by the runtime -----------------------------------------------------

  override webSocketMessage(socket: WebSocket, data: ArrayBuffer | string): void {
    const visitor = socket.deserializeAttachment() as Visitor | null
    if (!visitor || typeof data === 'string') return
    if (Date.now() > visitor.until) return socket.close(CloseCode.Renew, 'Please connect again')
    if (data.byteLength > ROOM_LIMITS.messageBytes) return socket.close(CloseCode.TooLarge, 'The message is too large')
    if (!this.mayTalk(socket)) return socket.close(CloseCode.TooFast, 'Too many messages')
    try {
      this.handle(socket, visitor, new Uint8Array(data))
    } catch (error) {
      console.warn('Bad message', error)
      socket.close(CloseCode.BadMessage, 'The message could not be read')
    }
  }

  override webSocketClose(socket: WebSocket): void {
    this.leave(socket)
  }

  override webSocketError(socket: WebSocket): void {
    this.leave(socket)
  }

  // --- Inside --------------------------------------------------------------------

  private handle(socket: WebSocket, visitor: Visitor, data: Uint8Array): void {
    const decoder = decoding.createDecoder(data)
    switch (decoding.readVarUint(decoder)) {
      case Message.Sync: {
        const type = decoding.readVarUint(decoder)
        if (type === sync.messageYjsSyncStep1) return answer(socket, message(Message.Sync, (encoder) => sync.readSyncStep1(decoder, encoder, this.doc)))
        // Everything else changes the document. This check is what makes a viewer a viewer.
        if (!canWrite(visitor.role)) return
        if (this.saved.size > ROOM_LIMITS.documentBytes && !this.shrink()) return socket.close(CloseCode.TooLarge, 'The design is too large')
        Y.applyUpdate(this.doc, decoding.readVarUint8Array(decoder), socket)
        return
      }
      case Message.Awareness:
        this.takePresence(socket, visitor, decoding.readVarUint8Array(decoder))
        return
      case Message.Clock: {
        const theirs = decoding.readVarUint(decoder)
        return answer(socket, message(Message.Clock, (encoder) => {
          encoding.writeVarUint(encoder, theirs)
          encoding.writeVarUint(encoder, Date.now())
        }))
      }
    }
  }

  private takePresence(socket: WebSocket, visitor: Visitor, update: Uint8Array): void {
    if (update.length > ROOM_LIMITS.awarenessBytes) return
    const decoder = decoding.createDecoder(update)
    // An update is a number of entries and then the entries. People send one: their own.
    if (decoding.readVarUint(decoder) !== 1) return
    const entry = update.subarray(decoder.pos)
    const clientId = this.checkEntry(socket, visitor, decoder)
    if (clientId === null) return
    this.moved.set(clientId, entry)
    this.presenceTimer ??= setTimeout(() => this.passPresenceOn(), PRESENCE_DELAY_MS)
  }

  private passPresenceOn(): void {
    this.presenceTimer = null
    const entries = [...this.moved.values()]
    this.moved.clear()
    if (entries.length === 0) return
    const update = encoding.createEncoder()
    encoding.writeVarUint(update, entries.length)
    for (const entry of entries) encoding.writeUint8Array(update, entry)
    // It also goes back to those who moved. They ignore what they already know.
    this.broadcast(message(Message.Awareness, (encoder) => encoding.writeVarUint8Array(encoder, encoding.toUint8Array(update))), null)
  }

  /** People may only speak for themselves, under the name in their token. Returns their client id, or null. */
  private checkEntry(socket: WebSocket, visitor: Visitor, decoder: decoding.Decoder): number | null {
    const clientId = decoding.readVarUint(decoder)
    decoding.readVarUint(decoder)
    const state = JSON.parse(decoding.readVarString(decoder)) as { user?: { id?: unknown; name?: unknown } } | null
    if (state && (state.user?.id !== visitor.user || state.user.name !== visitor.name)) return null
    if (visitor.clientId === undefined) {
      const isTaken = this.ctx.getWebSockets().some((other) => other !== socket && (other.deserializeAttachment() as Visitor | null)?.clientId === clientId)
      if (isTaken) return null
      socket.serializeAttachment({ ...visitor, clientId } satisfies Visitor)
      return clientId
    }
    return visitor.clientId === clientId ? clientId : null
  }

  private readonly onDocumentChange = (update: Uint8Array, origin: unknown): void => {
    this.broadcast(message(Message.Sync, (encoder) => sync.writeUpdate(encoder, update)), origin)
    this.unsaved.push(update)
    this.saveTimer ??= setTimeout(() => this.save(), SAVE_DELAY_MS)
  }

  private broadcast(data: Uint8Array, except: unknown): void {
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === except || socket.readyState !== WebSocket.OPEN) continue
      try {
        socket.send(data)
      } catch {
        // It closed in this moment. webSocketClose follows.
      }
    }
  }

  private leave(socket: WebSocket): void {
    this.allowance.delete(socket)
    const clientId = (socket.deserializeAttachment() as Visitor | null)?.clientId
    if (clientId !== undefined) this.moved.delete(clientId)
    if (clientId !== undefined) this.broadcast(message(Message.Left, (encoder) => encoding.writeVarUint(encoder, clientId)), socket)
    if (this.ctx.getWebSockets().every((other) => other === socket || other.readyState !== WebSocket.OPEN)) this.save()
  }

  private save(): void {
    const updates = this.unsaved
    this.forgetUnsaved()
    this.saved.append(updates, this.doc)
  }

  private forgetUnsaved(): void {
    if (this.saveTimer !== null) clearTimeout(this.saveTimer)
    this.saveTimer = null
    this.unsaved = []
  }

  /** Merges what is stored. Returns whether it is small enough again. */
  private shrink(): boolean {
    this.forgetUnsaved()
    this.saved.replaceWith(Y.encodeStateAsUpdate(this.doc))
    return this.saved.size <= ROOM_LIMITS.documentBytes
  }

  /** Allows short bursts, but not a constant flood. */
  private mayTalk(socket: WebSocket): boolean {
    const now = Date.now()
    const { left, at } = this.allowance.get(socket) ?? { left: ROOM_LIMITS.burst, at: now }
    const next = Math.min(ROOM_LIMITS.burst, left + ((now - at) / 1000) * ROOM_LIMITS.messagesPerSecond) - 1
    this.allowance.set(socket, { left: next, at: now })
    return next >= 0
  }
}

/** Somebody who has just left may still have questions on the way. Their changes count, but nobody hears an answer. */
function answer(socket: WebSocket, data: Uint8Array): void {
  if (socket.readyState === WebSocket.OPEN) socket.send(data)
}

function message(type: number, write?: (encoder: encoding.Encoder) => void): Uint8Array {
  const encoder = encoding.createEncoder()
  encoding.writeVarUint(encoder, type)
  write?.(encoder)
  return encoding.toUint8Array(encoder)
}
