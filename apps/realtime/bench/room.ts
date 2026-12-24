/**
 * Puts 25 people into one room, on this computer. Everyone moves their cursor
 * 15 times a second and changes the design once a second.
 *
 * Measures how long an edit takes from one person's document to another's, and
 * checks that everybody ends with the same document.
 *
 *   pnpm bench:room [people] [seconds]
 */
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DesignDoc, Message, newId, shopDesign, signRoomToken, SUBPROTOCOL } from '@faultline/shared'
import { removeFolder, stopTree } from '../../../scripts/stop.mjs'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import * as sync from 'y-protocols/sync'

const [people, seconds] = [Number(process.argv[2] ?? 25), Number(process.argv[3] ?? 20)]
const [port, secret] = [8911, newId(32)]
const folder = join(import.meta.dirname, '..')
const storage = mkdtempSync(join(tmpdir(), 'faultline-bench-'))
const server = spawn(process.execPath, [join(folder, 'node_modules/wrangler/bin/wrangler.js'), 'dev', `--port=${port}`, '--ip=127.0.0.1', '--var', `ROOM_SECRET:${secret}`,
  '--log-level=error', '--show-interactive-dev-session=false', '--persist-to', storage], { cwd: folder, stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } })

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
async function until(check: () => boolean | Promise<boolean>, what: string, most = 30_000): Promise<void> {
  const end = Date.now() + most
  while (!await check()) {
    if (Date.now() > end) throw new Error(`Gave up waiting: ${what}`)
    await pause(20)
  }
}

const room = newId()
const delays: number[] = []
let cursorsSeen = 0
const closed: number[] = []
let lastMessageAt = 0

class Person {
  readonly design = new DesignDoc()
  private readonly seen = new Set<string>()
  private clock = 0
  isSynced = false

  private constructor(readonly name: string, readonly socket: WebSocket) {
    socket.binaryType = 'arraybuffer'
    socket.onmessage = ({ data }) => this.receive(new Uint8Array(data as ArrayBuffer))
    socket.onclose = ({ code }) => closed.push(code)
    this.design.doc.on('update', (update: Uint8Array, origin: unknown) => origin !== this && this.send(Message.Sync, (encoder) => sync.writeUpdate(encoder, update)))
    // Every edit carries the moment when it was made.
    const marks = this.design.doc.getMap<number>('bench')
    marks.observe((event) => {
      for (const key of event.keysChanged) {
        const mark = `${key} ${marks.get(key)}`
        if (event.transaction.origin === this && this.isSynced && !this.seen.has(mark)) delays.push(performance.now() - marks.get(key)!)
        this.seen.add(mark)
      }
    })
  }

  static async join(name: string): Promise<Person> {
    const token = await signRoomToken({ room, user: name, name, role: 'editor' }, secret)
    // Node sends no Origin header by itself, but the room asks for one, as browsers always send it.
    const options = { protocols: [SUBPROTOCOL, token], headers: { Origin: 'http://localhost:3000' } }
    const person = new Person(name, new WebSocket(`ws://127.0.0.1:${port}/rooms/${room}`, options as unknown as string[]))
    await until(() => person.socket.readyState === WebSocket.OPEN, `${name} connects`)
    person.send(Message.Sync, (encoder) => sync.writeSyncStep1(encoder, person.design.doc))
    await until(() => person.isSynced, `${name} gets the document`)
    return person
  }

  private receive(data: Uint8Array): void {
    lastMessageAt = performance.now()
    const decoder = decoding.createDecoder(data)
    const type = decoding.readVarUint(decoder)
    if (type === Message.Awareness) cursorsSeen++
    if (type !== Message.Sync) return
    const answer = encoding.createEncoder()
    encoding.writeVarUint(answer, Message.Sync)
    const kind = sync.readSyncMessage(decoder, answer, this.design.doc, this)
    if (kind === sync.messageYjsSyncStep1) this.socket.send(encoding.toUint8Array(answer))
    if (kind === sync.messageYjsSyncStep2) this.isSynced = true
  }

  private send(type: number, write: (encoder: encoding.Encoder) => void): void {
    if (this.socket.readyState !== WebSocket.OPEN) return
    const encoder = encoding.createEncoder()
    encoding.writeVarUint(encoder, type)
    write(encoder)
    this.socket.send(encoding.toUint8Array(encoder))
  }

  moveCursor(): void {
    const state = { user: { id: this.name, name: this.name }, selected: [], cursor: { x: Math.round(Math.random() * 900), y: Math.round(Math.random() * 500) } }
    this.send(Message.Awareness, (encoder) => {
      const inner = encoding.createEncoder()
      encoding.writeVarUint(inner, 1)
      encoding.writeVarUint(inner, this.design.doc.clientID)
      encoding.writeVarUint(inner, ++this.clock)
      encoding.writeVarString(inner, JSON.stringify(state))
      encoding.writeVarUint8Array(encoder, encoding.toUint8Array(inner))
    })
  }

  edit(): void {
    this.design.edit(() => {
      this.design.moveNodes([{ id: 'orders', x: Math.round(Math.random() * 900), y: 100 }])
      this.design.setConfig('shop-a', 'instances', 1 + Math.floor(Math.random() * 20))
      this.design.doc.getMap('bench').set(this.name, performance.now())
    })
  }
}

try {
  await until(() => fetch(`http://127.0.0.1:${port}/health`).then((response) => response.ok, () => false), 'the realtime server starts', 60_000)
  const first = await Person.join('person-0')
  first.design.fill(shopDesign, 'Load test')
  const everyone = [first, ...await Promise.all(Array.from({ length: people - 1 }, (_, i) => Person.join(`person-${i + 1}`)))]
  console.log(`${everyone.length} people are in the room. Working for ${seconds} seconds…`)

  const timers = everyone.flatMap((person, i) => {
    const offset = (i / people) * 1000
    const start = (action: () => void, every: number): NodeJS.Timeout => {
      const timer = setTimeout(function again() {
        action()
        timer.refresh()
      }, every)
      return timer
    }
    return [start(() => person.moveCursor(), 1000 / 15 + offset / 1000), start(() => person.edit(), 1000 + offset / 50)]
  })
  await pause(seconds * 1000)
  timers.forEach(clearTimeout)

  const states = (): number => new Set(everyone.map((person) => JSON.stringify([person.design.read(), person.design.doc.getMap('bench').toJSON()], (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value as object).sort()) : value))).size
  const stoppedAt = performance.now()
  try {
    await until(() => states() === 1, 'everyone has the same document', 15_000)
  } finally {
    console.log(`Different documents at the end: ${states()}. Messages still arrived for ${((lastMessageAt - stoppedAt) / 1000).toFixed(1)} s after the last edit.\nConnections lost: ${closed.length} ${closed.join(' ')}`)
  }
  delays.sort((a, b) => a - b)
  const at = (share: number): string => `${delays[Math.floor(delays.length * share)].toFixed(1)} ms`
  console.log(`Edits received: ${delays.length}\nMessages with cursors received: ${cursorsSeen}`)
  console.log(`An edit reached another person after: median ${at(0.5)}, p95 ${at(0.95)}, p99 ${at(0.99)}\nEveryone has the same document: yes`)
  if (closed.length > 0) process.exitCode = 1
  everyone.forEach((person) => person.socket.close())
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  stopTree(server)
  removeFolder(storage)
}
