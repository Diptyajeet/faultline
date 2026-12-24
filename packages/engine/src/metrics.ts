import { countReady } from './components/service'
import { monthlyCost } from './cost'
import { bucketOf, createHistogram, percentile } from './histogram'
import type { Simulation } from './simulation'
import { ServerState } from './state'
import type { NodeState } from './state'
import { FRAME_MICROS, FRAMES_PER_SECOND, MICROS_PER_MS, secondsToMicros } from './time'
import { EDGE_COLUMNS, EdgeColumn, NODE_COLUMNS, NodeColumn, NodeStatus, SYSTEM_COLUMNS, SystemColumn } from './types'
import type { DesignNode, RunTotals } from './types'
import { lineLength } from './waiting-line'

export type MetricsState = {
  framesRecorded: number
  created: number
  completed: number
  failed: number
  frameCreated: number
  frameCompleted: number
  frameFailed: number
  staleReads: number
  costSum: number
  /** Latency of successful requests in the whole run, in this second and in the one before. */
  allLatency: Int32Array
  recentLatency: Int32Array
  previousLatency: Int32Array
}

export function createMetrics(): MetricsState {
  return {
    framesRecorded: 0, created: 0, completed: 0, failed: 0, frameCreated: 0, frameCompleted: 0, frameFailed: 0,
    staleReads: 0, costSum: 0,
    allLatency: createHistogram(), recentLatency: createHistogram(), previousLatency: createHistogram(),
  }
}

export function recordRequestStart(sim: Simulation): void {
  sim.metrics.created++
  sim.metrics.frameCreated++
}

export function recordRequestEnd(sim: Simulation, source: number, latency: number, reason: number): void {
  const { metrics } = sim
  if (reason !== 0) {
    if (metrics.failed === 0) sim.record({ type: 'firstError', target: sim.topology.nodes[source].id, value: reason })
    metrics.failed++
    metrics.frameFailed++
    return
  }
  metrics.completed++
  metrics.frameCompleted++
  const bucket = bucketOf(latency)
  metrics.allLatency[bucket]++
  metrics.recentLatency[bucket]++
}

/** Slots in use changed. Adds up slots x time, which gives average utilisation over any period. */
export function changeBusy(sim: Simulation, node: NodeState, change: number): void {
  node.busyArea += node.busySlots * (sim.now - node.busyChangedAt)
  node.busyChangedAt = sim.now
  node.busySlots += change
}

/** Writes one row of measurements and starts the counters again. */
export function recordFrame(sim: Simulation): Float32Array {
  const { metrics, topology } = sim
  const row = new Float32Array(topology.layout.stride)
  let cost = 0

  sim.nodes.forEach((state, index) => {
    const node = topology.nodes[index]
    const at = SYSTEM_COLUMNS + index * NODE_COLUMNS
    const capacity = slotCapacity(node, state)
    changeBusy(sim, state, 0)
    const area = state.busyArea - state.areaAtLastFrame
    state.areaAtLastFrame = state.busyArea
    const utilisation = capacity > 0 ? Math.min(1, area / (capacity * FRAME_MICROS)) : 0
    const depth = queueDepth(state)
    cost += monthlyCost(node, state)

    row[at + NodeColumn.Arrivals] = state.frameArrivals
    row[at + NodeColumn.Completed] = state.frameCompleted
    row[at + NodeColumn.Failed] = state.frameFailed
    row[at + NodeColumn.QueueDepth] = depth
    row[at + NodeColumn.Utilisation] = utilisation
    row[at + NodeColumn.Alive] = aliveCount(state)
    row[at + NodeColumn.Special] = state.frameSpecial
    updateStatus(sim, index, utilisation, depth)
    row[at + NodeColumn.Status] = state.status
    state.frameArrivals = 0
    state.frameCompleted = 0
    state.frameFailed = 0
    state.frameSpecial = 0
  })

  sim.edges.forEach((state, index) => {
    const at = SYSTEM_COLUMNS + sim.nodes.length * NODE_COLUMNS + index * EDGE_COLUMNS
    row[at + EdgeColumn.Sent] = state.frameSent
    row[at + EdgeColumn.Succeeded] = state.frameSucceeded
    row[at + EdgeColumn.Failed] = state.frameFailed
    row[at + EdgeColumn.Breaker] = state.breaker
    state.frameSent = 0
    state.frameSucceeded = 0
    state.frameFailed = 0
  })

  const latency = (share: number): number =>
    percentile(share, metrics.recentLatency, metrics.previousLatency) / MICROS_PER_MS
  row[SystemColumn.Created] = metrics.frameCreated
  row[SystemColumn.Completed] = metrics.frameCompleted
  row[SystemColumn.Failed] = metrics.frameFailed
  row[SystemColumn.InProgress] = metrics.created - metrics.completed - metrics.failed
  row[SystemColumn.P50Ms] = latency(0.5)
  row[SystemColumn.P95Ms] = latency(0.95)
  row[SystemColumn.P99Ms] = latency(0.99)
  row[SystemColumn.MonthlyCost] = cost
  metrics.costSum += cost
  metrics.frameCreated = 0
  metrics.frameCompleted = 0
  metrics.frameFailed = 0
  metrics.framesRecorded++

  if (metrics.framesRecorded % FRAMES_PER_SECOND === 0) {
    metrics.previousLatency = metrics.recentLatency
    metrics.recentLatency = createHistogram()
    for (const state of sim.nodes) {
      state.previousCompleted = state.recentCompleted
      state.previousFailed = state.recentFailed
      state.recentCompleted = 0
      state.recentFailed = 0
    }
  }
  return row
}

function slotCapacity(node: DesignNode, state: NodeState): number {
  if (node.kind === 'service') return state.kind === 'service' ? countReady(state) * node.config.concurrency : 0
  if (node.kind === 'database') return aliveCount(state) * node.config.connectionLimit
  return 0
}

function aliveCount(state: NodeState): number {
  if (state.kind === 'service') return countReady(state)
  if (state.kind === 'database') return state.servers.filter((server) => server.state === ServerState.Ready).length
  return state.down ? 0 : 1
}

function queueDepth(state: NodeState): number {
  if (state.kind === 'service') return lineLength(state.line)
  if (state.kind === 'database') return state.lines.reduce((total, line) => total + lineLength(line), 0)
  if (state.kind === 'queue') return lineLength(state.line) + state.waitingAgain
  return 0
}

function waitingLimit(node: DesignNode): number {
  if (node.kind === 'service' || node.kind === 'database') return node.config.queueLimit
  return node.kind === 'queue' ? node.config.capacity : 0
}

// --- Health, as shown on the canvas --------------------------------------------

const FAILING_SHARE = 0.2
const STRAINED_SHARE = 0.01
const STRAINED_LOAD = 0.9
const MIN_CALLS_TO_JUDGE = 5
const RECOVERY_MICROS = secondsToMicros(3)
const SETTLE_MICROS = secondsToMicros(1)

function updateStatus(sim: Simulation, index: number, utilisation: number, depth: number): void {
  const state = sim.nodes[index]
  state.recentCompleted += state.frameCompleted
  state.recentFailed += state.frameFailed
  state.load = state.load * 0.8 + utilisation * 0.2
  const seen = judge(sim.topology.nodes[index], state, depth)
  const next = nextStatus(state, seen, sim.now - state.statusSince)
  if (next === state.status) return
  sim.record({ type: 'status', target: sim.topology.nodes[index].id, value: next, previous: state.status })
  state.status = next
  state.statusSince = sim.now
}

function judge(node: DesignNode, state: NodeState, depth: number): number {
  if (state.down || aliveCount(state) === 0) return NodeStatus.Down
  if (state.kind === 'database' && state.servers[state.primary].state !== ServerState.Ready) return NodeStatus.Down
  const failed = state.recentFailed + state.previousFailed
  const finished = failed + state.recentCompleted + state.previousCompleted
  const errorShare = finished >= MIN_CALLS_TO_JUDGE ? failed / finished : 0
  if (errorShare >= FAILING_SHARE) return NodeStatus.Failing
  const limit = waitingLimit(node)
  const lineIsLong = limit > 0 && depth > limit / 2
  return errorShare >= STRAINED_SHARE || state.load > STRAINED_LOAD || lineIsLong ? NodeStatus.Strained : NodeStatus.Healthy
}

/** Bad news shows at once. Good news waits a little, so the picture does not flicker. */
function nextStatus(state: NodeState, seen: number, sinceChange: number): number {
  const wasBroken = state.status === NodeStatus.Failing || state.status === NodeStatus.Down
  const isBroken = seen === NodeStatus.Failing || seen === NodeStatus.Down
  if (isBroken) return seen
  if (wasBroken) return NodeStatus.Recovering
  if (state.status === NodeStatus.Recovering) return sinceChange >= RECOVERY_MICROS ? seen : NodeStatus.Recovering
  if (seen === NodeStatus.Healthy && sinceChange < SETTLE_MICROS) return state.status
  return seen
}

export function totals(sim: Simulation): RunTotals {
  const { metrics } = sim
  const latency = (share: number): number => percentile(share, metrics.allLatency) / MICROS_PER_MS
  return {
    created: metrics.created,
    completed: metrics.completed,
    failed: metrics.failed,
    inProgress: metrics.created - metrics.completed - metrics.failed,
    p50Ms: latency(0.5),
    p95Ms: latency(0.95),
    p99Ms: latency(0.99),
    monthlyCost: metrics.framesRecorded > 0 ? metrics.costSum / metrics.framesRecorded : 0,
    staleReads: metrics.staleReads,
    eventsProcessed: sim.eventsProcessed,
  }
}
