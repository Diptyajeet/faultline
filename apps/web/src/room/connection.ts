import type { Role } from '@faultline/shared'
import { canWrite, CloseCode, Message, PING, SUBPROTOCOL } from '@faultline/shared'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import type { Awareness } from 'y-protocols/awareness'
import { applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness'
import * as sync from 'y-protocols/sync'
import * as Y from 'yjs'

export type LiveState =
  /** There is no realtime server. */
  | 'off'
  | 'connecting' | 'live'
  /** The connection broke. Work goes on and is merged later. */
  | 'offline'
  /** Several attempts failed, although this device is online. */
  | 'unavailable'
  | 'full'

export type Pass = { role: Role; person: { id: string; name: string }; room: { url: string; token: string } | null }

type Handlers = {
  /** Asks the web server for a pass. 'gone' means that this person may not enter any more. */
  getPass(): Promise<Pass | 'gone'>
  onPass(pass: Pass): void
  onState(state: LiveState): void
  onSynced(): void
  onGone(): void
  /** Server clock minus this clock, in milliseconds. */
  onClock(offset: number): void
}

/** Changes are collected for this long, so dragging sends about 20 small messages a second. */
const SEND_INTERVAL_MS = 50
const PING_INTERVAL_MS = 20_000
const LONGEST_WAIT_MS = 30_000
const CLOCK_SAMPLES = 4

/**
 * Keeps one document in step with its room. It reconnects by itself, and after
 * each connection both sides send what the other is missing, so it does not
 * matter how long somebody was offline.
 */
export class RoomConnection {
  private socket: WebSocket | null = null
  private role: Role = 'viewer'
  private state: LiveState | null = null
  private failures = 0
  private retryTimer: ReturnType<typeof setTimeout> | undefined
  private sendTimer: ReturnType<typeof setTimeout> | undefined
  private pingTimer: ReturnType<typeof setInterval> | undefined
  private outbox: Uint8Array[] = []
  private presenceChanged = false
  private lastHeard = 0
  private bestRoundTrip = Infinity
  private stopped = false

  constructor(private readonly doc: Y.Doc, private readonly awareness: Awareness, private readonly handlers: Handlers) {
    doc.on('update', this.onDocumentChange)
    awareness.on('update', this.onPresenceChange)
    window.addEventListener('online', this.onOnline)
    window.addEventListener('offline', this.onOffline)
    void this.connect()
  }

  destroy(): void {
    this.stop()
    this.doc.off('update', this.onDocumentChange)
    this.awareness.off('update', this.onPresenceChange)
    window.removeEventListener('online', this.onOnline)
    window.removeEventListener('offline', this.onOffline)
  }

  private stop(): void {
    this.flush()
    this.stopped = true
    clearTimeout(this.retryTimer)
    clearTimeout(this.sendTimer)
    clearInterval(this.pingTimer)
    const socket = this.socket
    this.socket = null
    socket?.close(1000)
  }

  private setState(state: LiveState): void {
    if (state === this.state) return
    this.state = state
    this.handlers.onState(state)
  }

  // --- Connecting ----------------------------------------------------------------

  private async connect(): Promise<void> {
    clearTimeout(this.retryTimer)
    if (this.stopped || this.socket) return
    if (this.state === null || this.state === 'full') this.setState('connecting')
    let pass: Pass | 'gone'
    try {
      pass = await this.handlers.getPass()
    } catch {
      return this.retryLater()
    }
    if (this.stopped || this.socket) return
    if (pass === 'gone') {
      this.stop()
      return this.handlers.onGone()
    }
    this.role = pass.role
    this.handlers.onPass(pass)
    if (!pass.room) return this.setState('off')

    const socket = new WebSocket(pass.room.url, [SUBPROTOCOL, pass.room.token])
    socket.binaryType = 'arraybuffer'
    this.socket = socket
    socket.onopen = () => this.onOpen()
    socket.onmessage = ({ data }: MessageEvent<ArrayBuffer | string>) => {
      this.lastHeard = Date.now()
      if (typeof data !== 'string') this.receive(new Uint8Array(data))
    }
    socket.onclose = ({ code }) => {
      if (this.socket === socket) this.onClose(code)
    }
  }

  private onOpen(): void {
    this.lastHeard = Date.now()
    this.bestRoundTrip = Infinity
    this.outbox = []
    this.send(Message.Sync, (encoder) => sync.writeSyncStep1(encoder, this.doc))
    for (let i = 0; i < CLOCK_SAMPLES; i++) this.askClock()
    this.sendPresence()
    clearInterval(this.pingTimer)
    this.pingTimer = setInterval(() => {
      // A dead network does not close a socket. Silence does tell.
      if (Date.now() - this.lastHeard > PING_INTERVAL_MS * 2.5) return this.socket?.close()
      this.socket?.send(PING)
    }, PING_INTERVAL_MS)
  }

  private onClose(code: number): void {
    this.socket = null
    clearInterval(this.pingTimer)
    this.forgetOthers()
    if (this.stopped) return
    if (code === CloseCode.RoomDeleted) {
      this.stop()
      return this.handlers.onGone()
    }
    if (code === CloseCode.Renew) return void this.connect()
    if (code === CloseCode.RoomFull) {
      this.setState('full')
      this.retryTimer = setTimeout(() => void this.connect(), LONGEST_WAIT_MS)
      return
    }
    this.retryLater()
  }

  private retryLater(): void {
    if (this.stopped) return
    this.failures++
    this.setState(navigator.onLine && this.failures >= 4 ? 'unavailable' : 'offline')
    // Random waiting times, so that a whole room does not come back in the same moment.
    const wait = Math.min(LONGEST_WAIT_MS, 500 * 2 ** this.failures) * (0.5 + Math.random() / 2)
    clearTimeout(this.retryTimer)
    this.retryTimer = setTimeout(() => void this.connect(), wait)
  }

  private readonly onOnline = (): void => {
    this.failures = 0
    void this.connect()
  }

  private readonly onOffline = (): void => {
    const socket = this.socket
    if (!socket) return this.setState('offline')
    // Browsers may take minutes to notice, so do not wait for them.
    this.socket = null
    socket.close()
    this.onClose(1006)
  }

  // --- Receiving -----------------------------------------------------------------

  private receive(data: Uint8Array): void {
    const decoder = decoding.createDecoder(data)
    switch (decoding.readVarUint(decoder)) {
      case Message.Sync: {
        const answer = encoding.createEncoder()
        encoding.writeVarUint(answer, Message.Sync)
        const type = sync.readSyncMessage(decoder, answer, this.doc, this)
        if (type === sync.messageYjsSyncStep1) this.socket?.send(encoding.toUint8Array(answer))
        if (type === sync.messageYjsSyncStep2) {
          this.failures = 0
          this.setState('live')
          this.handlers.onSynced()
        }
        return
      }
      case Message.Awareness:
        return applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(decoder), this)
      case Message.Hello:
        return this.sendPresence()
      case Message.Left:
        return removeAwarenessStates(this.awareness, [decoding.readVarUint(decoder)], this)
      case Message.Clock: {
        // The answer that travelled fastest is the most exact one.
        const [sent, theirs] = [decoding.readVarUint(decoder), decoding.readVarUint(decoder)]
        const roundTrip = Date.now() - sent
        if (roundTrip > this.bestRoundTrip) return
        this.bestRoundTrip = roundTrip
        this.handlers.onClock(theirs + roundTrip / 2 - Date.now())
      }
    }
  }

  private forgetOthers(): void {
    removeAwarenessStates(this.awareness, [...this.awareness.getStates().keys()].filter((id) => id !== this.doc.clientID), this)
  }

  // --- Sending -------------------------------------------------------------------

  private readonly onDocumentChange = (update: Uint8Array, origin: unknown): void => {
    if (origin === this || !canWrite(this.role)) return
    this.outbox.push(update)
    this.sendSoon()
  }

  private readonly onPresenceChange = (_: unknown, origin: unknown): void => {
    if (origin !== 'local') return
    this.presenceChanged = true
    this.sendSoon()
  }

  private sendSoon(): void {
    this.sendTimer ??= setTimeout(() => this.flush(), SEND_INTERVAL_MS)
  }

  private flush(): void {
    clearTimeout(this.sendTimer)
    this.sendTimer = undefined
    // Without a connection there is nothing to keep: the next one compares the documents.
    const updates = this.outbox
    this.outbox = []
    if (updates.length > 0) this.send(Message.Sync, (encoder) => sync.writeUpdate(encoder, Y.mergeUpdates(updates)))
    if (this.presenceChanged) this.sendPresence()
  }

  private sendPresence(): void {
    this.presenceChanged = false
    if (!this.awareness.getLocalState()) return
    this.send(Message.Awareness, (encoder) => encoding.writeVarUint8Array(encoder, encodeAwarenessUpdate(this.awareness, [this.doc.clientID])))
  }

  private askClock(): void {
    this.send(Message.Clock, (encoder) => encoding.writeVarUint(encoder, Date.now()))
  }

  private send(type: number, write: (encoder: encoding.Encoder) => void): void {
    if (this.socket?.readyState !== WebSocket.OPEN) return
    const encoder = encoding.createEncoder()
    encoding.writeVarUint(encoder, type)
    write(encoder)
    this.socket.send(encoding.toUint8Array(encoder))
  }
}
