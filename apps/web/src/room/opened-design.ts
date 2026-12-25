import type { Role } from '@faultline/shared'
import { canWrite, DesignDoc, newId, TEMPLATES } from '@faultline/shared'
import { IndexeddbPersistence } from 'y-indexeddb'
import { Awareness } from 'y-protocols/awareness'
import { setLinkRole } from '@/app/designs/actions'
import { authClient } from '@/lib/auth-client'
import { forgetEntry, localDesigns, rememberDesign, whenStored } from '@/lib/local-designs'
import { Store } from '@/lib/store'
import { Simulator } from '@/sim/simulator'
import type { LiveState, Pass } from './connection'
import { RoomConnection } from './connection'
import type { Person } from './presence'
import { othersIn } from './presence'
import type { ServerCopy } from './server-copy'
import { startFromCopy, writeCopy } from './server-copy'

export type LinkRole = 'none' | 'viewer' | 'editor'
/** What the web server already knows when the page is made. */
export type Known = {
  /** Null when there is no such design on the server, or it is private. */
  design: (ServerCopy & { role: Role; linkRole: LinkRole }) | null
  person: { id: string; name: string; isGuest: boolean } | null
  /** Whether this server has accounts at all. */
  accounts: boolean
}

export type RoomState = {
  phase: 'opening' | 'waiting' | 'ready' | 'missing'
  role: Role
  linkRole: LinkRole
  live: LiveState
  /** Where the newest version is safe. */
  saved: 'device' | 'saving' | 'account' | 'failed'
  people: Person[]
}

const SAVE_DELAY_MS = 1500

/** One open design: its document, where it is stored, and the connection to its room. */
export class OpenedDesign {
  readonly doc = new DesignDoc()
  readonly simulator = new Simulator()
  readonly awareness = new Awareness(this.doc.doc)
  readonly state: Store<RoomState>
  private readonly storage: IndexeddbPersistence
  private connection: RoomConnection | null = null
  private saveTimer: ReturnType<typeof setTimeout> | undefined
  private isOnServer: boolean
  private closed = false
  /** Goes up when the owner chooses who may open the design. */
  private linkRoleVersion = 0

  constructor(readonly id: string, private known: Known, template: string | undefined) {
    this.isOnServer = known.design !== null
    this.state = new Store<RoomState>({
      phase: 'opening', role: known.design?.role ?? 'owner', linkRole: known.design?.linkRole ?? 'none',
      live: 'off', saved: this.isOnServer ? 'account' : 'device', people: [],
    })
    this.storage = new IndexeddbPersistence(`design-${id}`, this.doc.doc)
    // Private windows may refuse storage. The design then lives until the page closes.
    const open = (): Promise<void> => this.open(template)
    this.storage.whenSynced.then(open, open)
    this.awareness.on('change', this.onPresence)
    window.addEventListener('pagehide', this.onLeave)
  }

  private async open(template: string | undefined): Promise<void> {
    if (this.closed) return
    const { doc, simulator } = this
    if (!this.isOnServer) {
      const chosen = TEMPLATES.find((each) => each.id === template)
      if (template !== undefined) {
        doc.fill(chosen?.design ?? { nodes: [], edges: [] }, chosen?.name ?? 'Untitled design')
        // Nobody sees the design before it is stored, so leaving right away cannot lose it.
        await whenStored(this.storage).catch(() => {})
        if (this.closed) return
      } else if (!localDesigns().some((each) => each.id === this.id)) return this.state.set({ phase: 'missing' })
    }
    simulator.follow(doc.readRun())
    doc.onRunChange(() => simulator.follow(doc.readRun()))
    doc.onDesignChange(() => this.rememberHere())
    doc.doc.on('update', this.onChange)
    this.rememberHere()
    // A design that is new on this device first needs the room's document, and not an old copy of it.
    this.state.set({ phase: doc.isFresh ? 'waiting' : 'ready' })
    if (this.isOnServer) this.connect()
    else if (this.known.person) void this.save()
  }

  close(): void {
    this.onLeave()
    this.closed = true
    window.removeEventListener('pagehide', this.onLeave)
    this.connection?.destroy()
    this.simulator.destroy()
    this.awareness.destroy()
    void this.storage.destroy()
    this.doc.destroy()
  }

  /** People without an account find their designs through the list on this device. */
  private rememberHere(): void {
    const hasAccount = this.known.person !== null && !this.known.person.isGuest
    if (this.state.get().role === 'owner' && !(this.isOnServer && hasAccount)) rememberDesign(this.id, this.doc.title)
  }

  // --- The room ------------------------------------------------------------------

  private connect(): void {
    if (this.connection) return
    this.connection = new RoomConnection(this.doc.doc, this.awareness, {
      getPass: () => this.getPass(),
      onPass: (pass) => this.onPass(pass),
      onState: (live) => this.state.set({ live }),
      onSynced: () => this.fillIfFresh(),
      onGone: () => this.state.set({ phase: 'missing' }),
      onClock: (offset) => (this.simulator.clockOffset = offset),
    })
  }

  private async getPass(): Promise<Pass | 'gone'> {
    const { linkRoleVersion } = this
    const response = await fetch(`/api/designs/${this.id}/access`, { method: 'POST', body: JSON.stringify({ guest: guestId() }) })
    if (response.status === 404) return 'gone'
    if (!response.ok) throw new Error(`No access: ${response.status}`)
    const pass = await response.json() as Pass & { linkRole: LinkRole }
    this.state.set({ role: pass.role })
    // If the owner has chosen something since the question was sent, this answer may be older than the choice.
    if (linkRoleVersion === this.linkRoleVersion) this.state.set({ linkRole: pass.linkRole })
    return pass
  }

  async chooseLinkRole(linkRole: LinkRole): Promise<boolean> {
    this.linkRoleVersion++
    const done = await setLinkRole(this.id, linkRole)
    this.linkRoleVersion++
    if (done) this.state.set({ linkRole })
    return done
  }

  private onPass(pass: Pass): void {
    this.awareness.setLocalStateField('user', pass.person)
    if (pass.room) return
    this.fillIfFresh()
    // Without a room, only the server knows about a new title from the dashboard.
    const title = this.known.design?.title
    if (title && title !== this.doc.title) this.doc.setTitle(title)
  }

  /** The room has nothing yet, for example after "Duplicate" or before the owner's changes arrive. */
  private fillIfFresh(): void {
    const { design } = this.known
    if (design) startFromCopy(this.doc, design)
    this.state.set({ phase: 'ready' })
  }

  setPresence(field: 'selected' | 'cursor' | 'view', value: unknown): void {
    if (this.connection) this.awareness.setLocalStateField(field, value)
  }

  private readonly onPresence = (): void => {
    const people = othersIn(this.awareness)
    // Cursors move all the time. Only names and selections matter to the rest of the interface.
    if (JSON.stringify(people) !== JSON.stringify(this.state.get().people)) this.state.set({ people })
  }

  // --- Saving --------------------------------------------------------------------

  private readonly onChange = (_update: Uint8Array, origin: unknown): void => {
    // Whoever made a change also saves it. Changes that arrive are saved by the others.
    if (origin === this.connection || origin === this.storage || !this.known.person && !this.isOnServer) return
    if (!canWrite(this.state.get().role)) return
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => void this.save(), SAVE_DELAY_MS)
  }

  private readonly onLeave = (): void => {
    if (this.saveTimer !== undefined) void this.save()
  }

  async save(): Promise<boolean> {
    clearTimeout(this.saveTimer)
    this.saveTimer = undefined
    this.state.set({ saved: 'saving' })
    try {
      const body = writeCopy(this.doc)
      // keepalive lets the request finish after the page has closed, but only allows small ones.
      const response = await fetch(`/api/designs/${this.id}`, { method: 'PUT', body, keepalive: body.length < 60_000 })
      if (!response.ok) throw new Error(`Not saved: ${response.status}`)
    } catch {
      this.state.set({ saved: 'failed' })
      return false
    }
    if (this.closed) return true
    this.isOnServer = true
    if (this.known.person && !this.known.person.isGuest) forgetEntry(this.id)
    this.state.set({ saved: 'account' })
    this.connect()
    return true
  }

  /** Before something can be shared it must be on the server, and that needs somebody it belongs to. */
  async prepareSharing(): Promise<boolean> {
    if (!this.known.person) {
      const { data } = await authClient.signIn.anonymous()
      if (!data) return false
      this.known = { ...this.known, person: { id: data.user.id, name: data.user.name, isGuest: true } }
    }
    return this.isOnServer || this.save()
  }
}

/** Random, and only used to recognise the same visitor after a reconnection. */
function guestId(): string {
  try {
    const known = localStorage.getItem('faultline-guest')
    if (known) return known
    const fresh = newId(12)
    localStorage.setItem('faultline-guest', fresh)
    return fresh
  } catch {
    return newId(12)
  }
}
