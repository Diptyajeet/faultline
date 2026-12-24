import { DEFAULT_CONFIG, DEFAULT_EDGE, ENGINE_VERSION } from '@faultline/engine'
import type { DesignEdge, FaultEvent, NodeKind } from '@faultline/engine'
import * as Y from 'yjs'
import { findCycle } from './check-design'
import type { Design, PlacedNode, Playback, RunRecord } from './schema'
import { designSchema, edgeConfigSchema, faultSchema, idSchema, LIMITS, nameSchema, nodeConfigSchemas, playbackSchema, SCHEMA_VERSION } from './schema'
import { NODE_KINDS } from './fields'

/** Marks changes made by this person, which is what undo looks for. */
export const LOCAL_EDIT = Symbol('local edit')
/** Marks play, pause and faults, which undo leaves alone. */
export const LOCAL_RUN = Symbol('local run')

/** Settings sit next to the other keys of a component, so they get a prefix. */
const CONFIG_PREFIX = 'c:'
type Item = Y.Map<unknown>
type RunStart = Omit<RunRecord, 'faults' | 'playback'>

/**
 * The shared document of one room.
 *
 * nodes, edges: id -> map of fields. Every setting is its own key, so two people
 *               who change different settings of one component both succeed.
 * run:          'start' (run id, seed, frozen design), 'playback', and one key
 *               for each fault.
 * meta:         title and schema version.
 */
export class DesignDoc {
  readonly nodes: Y.Map<Item>
  readonly edges: Y.Map<Item>
  readonly run: Y.Map<unknown>
  readonly meta: Y.Map<unknown>
  readonly undoManager: Y.UndoManager
  private design: Design | null = null
  private runRecord: RunRecord | null | undefined
  private readonly designListeners = new Set<() => void>()
  private readonly runListeners = new Set<() => void>()
  private readonly nodeCache = new Map<string, PlacedNode>()
  private readonly edgeCache = new Map<string, DesignEdge>()

  constructor(readonly doc: Y.Doc = new Y.Doc()) {
    this.nodes = doc.getMap('nodes')
    this.edges = doc.getMap('edges')
    this.run = doc.getMap('run')
    this.meta = doc.getMap('meta')
    this.undoManager = new Y.UndoManager([this.nodes, this.edges], { trackedOrigins: new Set([LOCAL_EDIT]), captureTimeout: 400 })
    this.nodes.observeDeep((events) => this.forget(events, this.nodeCache))
    this.edges.observeDeep((events) => this.forget(events, this.edgeCache))
    this.run.observe(() => {
      this.runRecord = undefined
      this.runListeners.forEach((listener) => listener())
    })
    this.meta.observe(() => this.designListeners.forEach((listener) => listener()))
  }

  destroy(): void {
    this.undoManager.destroy()
    this.doc.destroy()
  }

  /** Forgets cached versions of what changed, so unchanged components keep their object identity. */
  private forget(events: Y.YEvent<Y.Map<unknown>>[], cache: Map<string, unknown>): void {
    for (const event of events) {
      if (event.path.length > 0) cache.delete(String(event.path[0]))
      else for (const id of event.changes.keys.keys()) cache.delete(id)
    }
    this.design = null
    this.designListeners.forEach((listener) => listener())
  }

  onDesignChange(listener: () => void): () => void {
    this.designListeners.add(listener)
    return () => this.designListeners.delete(listener)
  }

  onRunChange(listener: () => void): () => void {
    this.runListeners.add(listener)
    return () => this.runListeners.delete(listener)
  }

  // --- Reading -------------------------------------------------------------------

  /**
   * The design as everyone sees it. Merging can leave things that no single
   * person made: a connection to a deleted component, or a circle. They are
   * left out here by the same rules on every client, so all see the same. The
   * document itself is not rewritten, because clients would then fight over it.
   */
  read(): Design {
    if (this.design) return this.design
    const nodes = this.collect(this.nodes, this.nodeCache, readNode).slice(0, LIMITS.nodes)
    const known = new Set(nodes.map((node) => node.id))
    const edges: DesignEdge[] = []
    const pairs = new Set<string>()
    for (const edge of this.collect(this.edges, this.edgeCache, readEdge)) {
      const pair = `${edge.from} ${edge.to}`
      if (edges.length >= LIMITS.edges || !known.has(edge.from) || !known.has(edge.to) || pairs.has(pair)) continue
      edges.push(edge)
      if (findCycle({ nodes, edges })) edges.pop()
      else pairs.add(pair)
    }
    return (this.design = { nodes, edges })
  }

  private collect<T extends { id: string }>(source: Y.Map<Item>, cache: Map<string, T>, read: (id: string, item: Item) => T | null): T[] {
    const result: T[] = []
    for (const id of [...source.keys()].sort()) {
      const value = cache.get(id) ?? read(id, source.get(id)!)
      if (!value) continue
      cache.set(id, value)
      result.push(value)
    }
    return result
  }

  get title(): string {
    return nameSchema.catch('Untitled design').parse(this.meta.get('title'))
  }

  /** The current run, or null before the first one. */
  readRun(): RunRecord | null {
    if (this.runRecord !== undefined) return this.runRecord
    const start = this.run.get('start') as RunStart | undefined
    const playback = playbackSchema.safeParse(this.run.get('playback'))
    if (!start || !playback.success || !designSchema.safeParse(start.design).success) return (this.runRecord = null)
    const faults: FaultEvent[] = []
    for (const [key, value] of this.run) {
      // Faults of an earlier run may still arrive from somebody who was offline.
      if (!key.startsWith(`fault:${start.runId}:`)) continue
      const fault = faultSchema.safeParse(value)
      if (fault.success && faults.length < LIMITS.faults) faults.push(fault.data)
    }
    faults.sort((a, b) => a.atSimTime - b.atSimTime || (a.id < b.id ? -1 : 1))
    return (this.runRecord = { ...start, faults, playback: playback.data })
  }

  // --- Editing -------------------------------------------------------------------

  edit(change: () => void): void {
    this.doc.transact(change, LOCAL_EDIT)
  }

  addNode(node: PlacedNode): void {
    this.edit(() => this.nodes.set(node.id, toItem({ kind: node.kind, name: node.name, x: node.x, y: node.y }, node.config)))
  }

  addEdge(edge: DesignEdge): void {
    this.edit(() => this.edges.set(edge.id, toItem({ from: edge.from, to: edge.to }, edge.config)))
  }

  addAll(design: Design): void {
    this.edit(() => {
      design.nodes.forEach((node) => this.addNode(node))
      design.edges.forEach((edge) => this.addEdge(edge))
    })
  }

  moveNodes(moves: readonly { id: string; x: number; y: number }[]): void {
    this.edit(() => {
      for (const { id, x, y } of moves) {
        const item = this.nodes.get(id)
        if (!item) continue
        if (item.get('x') !== x) item.set('x', x)
        if (item.get('y') !== y) item.set('y', y)
      }
    })
  }

  rename(id: string, name: string): void {
    const valid = nameSchema.safeParse(name)
    if (valid.success) this.edit(() => this.nodes.get(id)?.set('name', valid.data))
  }

  setConfig(id: string, key: string, value: unknown): void {
    this.edit(() => (this.nodes.get(id) ?? this.edges.get(id))?.set(CONFIG_PREFIX + key, value))
  }

  /** Several settings in one step, so that one undo takes all of them back. */
  setConfigs(changes: readonly { target: string; setting: string; value: unknown }[]): void {
    this.edit(() => changes.forEach(({ target, setting, value }) => (this.nodes.get(target) ?? this.edges.get(target))?.set(CONFIG_PREFIX + setting, value)))
  }

  /** Removes components and connections, and the connections of removed components. */
  remove(ids: readonly string[]): void {
    const gone = new Set(ids)
    this.edit(() => {
      for (const [id, edge] of this.edges) {
        if (gone.has(id) || gone.has(edge.get('from') as string) || gone.has(edge.get('to') as string)) this.edges.delete(id)
      }
      for (const id of ids) this.nodes.delete(id)
    })
  }

  setTitle(title: string): void {
    const valid = nameSchema.safeParse(title)
    if (valid.success) this.edit(() => this.meta.set('title', valid.data))
  }

  /** Nobody has put anything into this document yet. A design that was emptied by hand is not fresh. */
  get isFresh(): boolean {
    return !this.meta.has('schemaVersion') && this.nodes.size === 0
  }

  /** Fills a fresh document, and does nothing to any other. */
  fill(design: Design, title: string): void {
    if (!this.isFresh) return
    this.doc.transact(() => {
      this.meta.set('schemaVersion', SCHEMA_VERSION)
      this.meta.set('title', title)
      design.nodes.forEach((node) => this.nodes.set(node.id, toItem({ kind: node.kind, name: node.name, x: node.x, y: node.y }, node.config)))
      design.edges.forEach((edge) => this.edges.set(edge.id, toItem({ from: edge.from, to: edge.to }, edge.config)))
    })
  }

  // --- Running -------------------------------------------------------------------

  /** Starts a new run with a frozen copy of the design. If two people do this together, Yjs keeps one for both. */
  startRun(runId: string, seed: number, playback: Playback, faults: readonly FaultEvent[] = []): void {
    this.doc.transact(() => {
      for (const key of [...this.run.keys()]) if (key.startsWith('fault:')) this.run.delete(key)
      const design = this.read()
      this.run.set('start', { runId, seed, engineVersion: ENGINE_VERSION, design } satisfies RunStart)
      this.run.set('playback', playback)
      for (const fault of faults) this.run.set(`fault:${runId}:${fault.id}`, fault)
    }, LOCAL_RUN)
  }

  /** Fills an empty document with a saved run, exactly as it was recorded. */
  loadRun({ faults, playback, ...start }: RunRecord, title: string): void {
    this.fill(start.design, title)
    this.doc.transact(() => {
      this.run.set('start', start satisfies RunStart)
      for (const fault of faults) this.run.set(`fault:${start.runId}:${fault.id}`, fault)
      this.run.set('playback', playback)
    }, LOCAL_RUN)
  }

  setPlayback(playback: Playback): void {
    this.doc.transact(() => this.run.set('playback', playback), LOCAL_RUN)
  }

  addFault(fault: FaultEvent): void {
    const run = this.readRun()
    if (!run || run.faults.length >= LIMITS.faults) return
    this.doc.transact(() => this.run.set(`fault:${run.runId}:${fault.id}`, fault), LOCAL_RUN)
  }
}

function toItem(fields: Record<string, unknown>, config: object): Item {
  const item: Item = new Y.Map()
  for (const [key, value] of Object.entries(fields)) item.set(key, value)
  for (const [key, value] of Object.entries(config)) item.set(CONFIG_PREFIX + key, value)
  return item
}

/**
 * Reads settings one by one. A missing or invalid value becomes the default, so
 * a document from an older version, or one that was tampered with, still opens.
 */
function readConfig(item: Item, defaults: object, schema: { shape: Record<string, unknown> }): Record<string, unknown> {
  const config: Record<string, unknown> = {}
  for (const [key, fallback] of Object.entries(defaults)) {
    const field = schema.shape[key] as { safeParse(value: unknown): { success: boolean } }
    const value = item.get(CONFIG_PREFIX + key)
    config[key] = field.safeParse(value).success ? value : fallback
  }
  return config
}

function readNode(id: string, item: Item): PlacedNode | null {
  const kind = item.get('kind') as NodeKind
  if (!idSchema.safeParse(id).success || !NODE_KINDS.includes(kind)) return null
  const number = (key: string): number => {
    const value = item.get(key)
    return typeof value === 'number' && Math.abs(value) <= 100_000 ? value : 0
  }
  return {
    id, kind, name: nameSchema.catch('Unnamed').parse(item.get('name')), x: number('x'), y: number('y'),
    config: readConfig(item, DEFAULT_CONFIG[kind], nodeConfigSchemas[kind]),
  } as unknown as PlacedNode
}

function readEdge(id: string, item: Item): DesignEdge | null {
  const [from, to] = [item.get('from'), item.get('to')]
  if (!idSchema.safeParse(id).success || typeof from !== 'string' || typeof to !== 'string') return null
  return { id, from, to, config: readConfig(item, DEFAULT_EDGE, edgeConfigSchema) as DesignEdge['config'] }
}

/** Short random ids, safe in URLs. The default length makes them impossible to guess. */
export function newId(length = 21): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
  const bytes = (globalThis as unknown as { crypto: { getRandomValues(bytes: Uint8Array): Uint8Array } }).crypto.getRandomValues(new Uint8Array(length))
  return Array.from(bytes, (byte) => alphabet[byte & 63]).join('')
}
