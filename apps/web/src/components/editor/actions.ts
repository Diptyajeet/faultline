import type { ConfigByKind, FaultEvent, FaultType, NodeKind } from '@faultline/engine'
import { DEFAULT_CONFIG, DEFAULT_EDGE, FRAME_MICROS } from '@faultline/engine'
import type { Change, Finding, PlacedNode, Playback, Replay } from '@faultline/shared'
import { applyChanges, checkDesign, KIND_INFO, LIMITS, newId, PROOF_SECOND, whyNotConnect } from '@faultline/shared'
import { RUN_LIMIT } from '@/sim/simulator'
import { rememberReplay } from '@/lib/local-replays'
import type { Session } from './session'
import { showToast } from './session'

/** Everything a person can do. Buttons, shortcuts and the command palette all call these. */

const playback = (session: Session, change: Partial<Playback>): Playback => {
  const { simulator } = session
  return {
    playing: simulator.playing, speed: simulator.speed, simTime: Math.round(simulator.simTime),
    ...change, serverTime: simulator.now(),
  }
}

/** In a replay, restarting plays the same run from its beginning. */
export function playFromStart(session: Session): void {
  if (session.canBreak) return void restart(session)
  if (session.canRun) session.doc.setPlayback(playback(session, { playing: true, simTime: 0 }))
}

export function restart(session: Session, seed?: number, faults: readonly FaultEvent[] = []): boolean {
  if (!session.canRun || !session.canBreak) return false
  const design = session.doc.read()
  const problem = checkDesign(design).find((each) => each.level === 'error')
  if (problem) {
    showToast(session.ui, problem.message, 'bad')
    if (problem.target) session.ui.set({ selected: [problem.target] })
    return false
  }
  const nextSeed = seed ?? session.doc.readRun()?.seed ?? session.script?.seed ?? 1
  const allFaults = [...session.script?.faults(design) ?? [], ...faults]
  session.doc.startRun(newId(12), nextSeed, playback(session, { playing: true, simTime: 0 }), allFaults)
  return true
}

export function togglePlay(session: Session): void {
  if (!session.canRun) return
  const { simulator, doc } = session
  if (!doc.readRun() || simulator.versionMismatch) return void restart(session)
  if (!simulator.playing && simulator.simTime >= RUN_LIMIT) return playFromStart(session)
  doc.setPlayback(playback(session, { playing: !simulator.playing }))
}

export function setSpeed(session: Session, speed: number): void {
  if (session.canRun && session.doc.readRun()) session.doc.setPlayback(playback(session, { speed }))
}

export function seek(session: Session, simTime: number): void {
  if (!session.canRun || !session.doc.readRun()) return
  session.doc.setPlayback(playback(session, { playing: false, simTime: Math.min(RUN_LIMIT, Math.max(0, Math.round(simTime))) }))
}

export const stepFrames = (session: Session, frames: number): void => seek(session, session.simulator.simTime + frames * FRAME_MICROS)

export const FAULT_LABELS: Record<FaultType, string> = {
  killInstance: 'Kill one server',
  killComponent: 'Kill it',
  addLatency: 'Add 200 ms',
  dropPackets: 'Drop 30% of packets',
  cutConnection: 'Cut it',
  trafficSpike: 'Traffic x10 for 10 s',
  cacheFlush: 'Empty it',
  heal: 'Repair',
}

export function faultsFor(kind: NodeKind | 'edge'): FaultType[] {
  switch (kind) {
    case 'source': return ['trafficSpike']
    case 'service': return ['killInstance', 'killComponent', 'addLatency']
    case 'database': return ['killInstance', 'killComponent', 'addLatency']
    case 'cache': return ['cacheFlush', 'killComponent', 'addLatency']
    case 'externalApi': return ['killComponent', 'addLatency']
    case 'loadBalancer':
    case 'queue': return ['killComponent']
    case 'edge': return ['cutConnection', 'dropPackets', 'addLatency']
  }
}

/** Breaks (or repairs) something at the moment being shown. If that is in the past, the future changes. */
export function injectFault(session: Session, type: FaultType, target: string): void {
  const { doc, simulator, canRun, canBreak } = session
  if (!canRun || !canBreak) return
  if (!doc.readRun() && !restart(session)) return
  if (!doc.readRun()?.design.nodes.concat(doc.readRun()!.design.edges as never[]).some((item) => item.id === target)) {
    return showToast(session.ui, 'This is not part of the current run yet. Restart to include it.', 'bad')
  }
  if (doc.readRun()!.faults.length >= LIMITS.faults) return showToast(session.ui, 'This run has reached its limit of faults.', 'bad')
  const params: FaultEvent['params'] = type === 'trafficSpike' ? { multiplier: 10, durationMs: 10_000 }
    : type === 'addLatency' ? { extraMs: 200 } : type === 'dropPackets' ? { dropRate: 0.3 } : {}
  doc.addFault({ id: newId(12), atSimTime: Math.max(1, Math.round(simulator.simTime)), type, target, params })
  if (!simulator.playing) doc.setPlayback(playback(session, { playing: true }))
}

/** Starts a new run in which the fault of a finding happens. The explanation of the run is the proof. */
export function proveFinding(session: Session, { proof }: Finding): void {
  session.ui.set({ selected: [] })
  restart(session, undefined, [{ id: newId(12), atSimTime: PROOF_SECOND * 1_000_000, ...proof }])
}

/** Applies suggested changes, if all of them are valid for the design as it is now. */
export function applySuggestion(session: Session, changes: readonly Change[]): boolean {
  if (!session.canEdit) return false
  const isValid = applyChanges(session.doc.read(), changes) !== null
  if (isValid) session.doc.setConfigs(changes)
  else showToast(session.ui, 'This suggestion does not fit the design any more.', 'bad')
  return isValid
}

/** The run, stopped at the moment being shown. */
export function currentReplay(session: Session): Replay | null {
  const run = session.doc.readRun()
  return run && { title: session.doc.title, savedAt: Date.now(), run: { ...run, playback: playback(session, { playing: false }) } }
}

export function saveReplay(session: Session): void {
  const replay = currentReplay(session)
  if (!replay) return
  const saved = rememberReplay(replay)
  showToast(session.ui, saved ? 'Replay saved on this device. Open it from Replays.' : 'This browser does not allow saving here.', saved ? 'plain' : 'bad')
}

// --- Editing -------------------------------------------------------------------

export function addComponent(session: Session, kind: NodeKind, at: { x: number; y: number }): string | null {
  if (!session.canEdit) return null
  const { nodes } = session.doc.read()
  if (nodes.length >= LIMITS.nodes) {
    showToast(session.ui, `A design can have at most ${LIMITS.nodes} components.`, 'bad')
    return null
  }
  const id = newId(10)
  const label = KIND_INFO[kind].label
  const taken = new Set(nodes.map((node) => node.name))
  let name = label
  for (let i = 2; taken.has(name); i++) name = `${label} ${i}`
  session.doc.addNode({ id, kind, name, x: Math.round(at.x), y: Math.round(at.y), config: DEFAULT_CONFIG[kind] as ConfigByKind[NodeKind] } as PlacedNode)
  session.ui.set({ selected: [id] })
  return id
}

/** A free place to the right of the selected component, or of the whole design. */
export function freePlace(session: Session): { x: number; y: number } {
  const { nodes } = session.doc.read()
  if (nodes.length === 0) return { x: 0, y: 0 }
  const anchor = nodes.find((node) => session.ui.get().selected.includes(node.id)) ?? nodes.reduce((a, b) => (b.x > a.x ? b : a))
  let place = { x: anchor.x + 270, y: anchor.y }
  while (nodes.some((node) => Math.abs(node.x - place.x) < 210 && Math.abs(node.y - place.y) < 90)) place = { ...place, y: place.y + 100 }
  return place
}

export function connect(session: Session, from: string, to: string): boolean {
  if (!session.canEdit) return false
  const reason = whyNotConnect(session.doc.read(), from, to)
  if (reason) showToast(session.ui, reason, 'bad')
  else session.doc.addEdge({ id: newId(10), from, to, config: { ...DEFAULT_EDGE } })
  return !reason
}

export function removeSelected(session: Session): void {
  const { selected } = session.ui.get()
  if (!session.canEdit || selected.length === 0) return
  session.doc.remove(selected)
  session.ui.set({ selected: [] })
}

const CLIPBOARD_KEY = 'faultline-clipboard'

export function copySelected(session: Session): void {
  const { selected } = session.ui.get()
  const design = session.doc.read()
  const nodes = design.nodes.filter((node) => selected.includes(node.id))
  if (nodes.length === 0) return
  const edges = design.edges.filter((edge) => nodes.some((n) => n.id === edge.from) && nodes.some((n) => n.id === edge.to))
  try {
    localStorage.setItem(CLIPBOARD_KEY, JSON.stringify({ nodes, edges }))
    showToast(session.ui, nodes.length === 1 ? `Copied ${nodes[0].name}.` : `Copied ${nodes.length} components.`)
  } catch {
    showToast(session.ui, 'This browser does not allow copying here.', 'bad')
  }
}

export async function paste(session: Session): Promise<void> {
  if (!session.canEdit) return
  const { designSchema } = await import('@faultline/shared')
  let copied
  try {
    copied = designSchema.safeParse(JSON.parse(localStorage.getItem(CLIPBOARD_KEY) ?? 'null'))
  } catch {
    return
  }
  if (!copied.success) return
  if (session.doc.read().nodes.length + copied.data.nodes.length > LIMITS.nodes) {
    return showToast(session.ui, `A design can have at most ${LIMITS.nodes} components.`, 'bad')
  }
  const ids = new Map(copied.data.nodes.map((node) => [node.id, newId(10)]))
  const nodes = copied.data.nodes.map((node) => ({ ...node, id: ids.get(node.id)!, x: node.x + 40, y: node.y + 40 }))
  session.doc.addAll({
    nodes,
    edges: copied.data.edges.map((edge) => ({ ...edge, id: newId(10), from: ids.get(edge.from)!, to: ids.get(edge.to)! })),
  })
  session.ui.set({ selected: nodes.map((node) => node.id) })
}
