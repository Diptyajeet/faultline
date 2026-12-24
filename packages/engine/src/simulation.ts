import { CallTable, Phase } from './call-table'
import type { CallTableSnapshot } from './call-table'
import { arriveAtCache, onCacheRead, onCacheResult } from './components/cache'
import { arriveAtDatabase, finishFailover, onDatabaseDone } from './components/database'
import { arriveAtExternalApi, onExternalApiDone } from './components/external-api'
import { arriveAtLoadBalancer, checkHealth, onLoadBalancerResult } from './components/load-balancer'
import { arriveAtQueue, onQueueResult, redeliver } from './components/queue'
import { arriveAtService, autoscale, onInstanceReady, onServiceDone, onServiceResult } from './components/service'
import { onSourceArrival, onSourceResult, startSource } from './components/source'
import { launchCall, onRejected, onResponse, onTimeout, respond } from './connection'
import { applyFault, endFault } from './faults'
import { createMetrics, recordFrame, totals } from './metrics'
import type { MetricsState } from './metrics'
import { EventQueue } from './event-queue'
import type { EventQueueSnapshot } from './event-queue'
import { deepCopy, Hasher } from './plain-data'
import { RandomStreams } from './random'
import { createEdgeState, createNodeState } from './state'
import type { EdgeState, NodeState } from './state'
import { FRAME_MICROS, secondsToMicros } from './time'
import { buildTopology } from './topology'
import type { Topology } from './topology'
import { Reason } from './types'
import type { DesignSnapshot, FaultEvent, FrameBatch, FrameLayout, RunTotals, SimEvent } from './types'

/** Everything that can be scheduled. Comments say what the two numbers a and b mean. */
export const EventType = {
  /** A request starts. a: source, b: epoch */
  SourceArrival: 0,
  /** A call reaches its receiver. a: call, b: generation. The same for all call events. */
  Arrive: 1,
  Response: 2,
  Timeout: 3,
  Retry: 4,
  /** The caller refuses to send because its breaker is open. */
  Rejected: 5,
  /** The receiver's own work on a call is over. */
  WorkDone: 6,
  /** a: load balancer */
  HealthCheck: 7,
  /** a: service */
  Autoscale: 8,
  /** a: service, b: instance */
  InstanceReady: 9,
  /** a: database */
  FailoverDone: 10,
  /** A failed message goes back to its queue. */
  Redeliver: 11,
  /** a: position in the fault list */
  FaultEnd: 12,
  Frame: 13,
} as const

export interface Engine {
  init(design: DesignSnapshot, seed: number, faults: readonly FaultEvent[]): void
  runUntil(simTime: number): FrameBatch
  snapshot(): EngineSnapshot
  restore(snapshot: EngineSnapshot): void
  addFault(fault: FaultEvent): void
  hash(): string
}

export type EngineSnapshot = {
  now: number
  appliedFaults: number
  eventsProcessed: number
  events: EventQueueSnapshot
  calls: CallTableSnapshot
  random: Uint32Array
  nodes: NodeState[]
  edges: EdgeState[]
  metrics: MetricsState
}

/**
 * The simulation itself: a loop that takes the earliest event, lets the right
 * component react, and repeats. Components react by changing state and
 * scheduling more events. Nothing here knows about real time.
 */
export class Simulation implements Engine {
  now = -1
  topology!: Topology
  events!: EventQueue
  calls!: CallTable
  random!: RandomStreams
  nodes!: NodeState[]
  edges!: EdgeState[]
  metrics!: MetricsState
  /** Sorted by time, then id. Faults stay out of the event queue so that a late one changes nothing before it. */
  faults: FaultEvent[] = []
  appliedFaults = 0
  eventsProcessed = 0

  /** Output that runUntil() hands over. It is not part of the state. */
  private frames: Float32Array[] = []
  private log: SimEvent[] = []

  init(design: DesignSnapshot, seed: number, faults: readonly FaultEvent[] = []): void {
    this.topology = buildTopology(design)
    const { nodes, edges } = this.topology
    const keyCount = nodes.reduce((most, node) => (node.kind === 'source' ? Math.max(most, node.config.keyCount) : most), 1)
    this.now = -1
    this.events = new EventQueue()
    this.calls = new CallTable()
    this.random = new RandomStreams(seed, [...nodes.map((node) => node.id), ...edges.map((edge) => edge.id)])
    this.nodes = nodes.map((node) => createNodeState(node, keyCount))
    this.edges = edges.map(createEdgeState)
    this.metrics = createMetrics()
    this.faults = [...faults].sort(compareFaults)
    this.appliedFaults = 0
    this.eventsProcessed = 0
    this.frames = []
    this.log = []

    this.events.push(FRAME_MICROS, EventType.Frame, 0, 0)
    nodes.forEach((node, index) => {
      if (node.kind === 'source') startSource(this, index)
      if (node.kind === 'loadBalancer' && node.config.healthChecks) {
        this.events.push(secondsToMicros(node.config.healthCheckSeconds), EventType.HealthCheck, index, 0)
      }
      if (node.kind === 'service' && node.config.autoscale) {
        this.events.push(secondsToMicros(1), EventType.Autoscale, index, 0)
      }
    })
  }

  get layout(): FrameLayout {
    return this.topology.layout
  }

  /** Handles every event up to and including the given time. Time never goes back. */
  runUntil(simTime: number): FrameBatch {
    for (;;) {
      const eventTime = this.events.nextTime()
      const faultTime = this.appliedFaults < this.faults.length ? this.faults[this.appliedFaults].atSimTime : Infinity
      if (Math.min(eventTime, faultTime) > simTime) break
      if (faultTime <= eventTime) {
        // At equal times the fault comes first, whether or not it was known in advance.
        this.now = faultTime
        applyFault(this, this.appliedFaults++)
      } else {
        this.events.pop()
        this.now = this.events.current.time
        this.eventsProcessed++
        this.handleEvent()
      }
    }
    this.now = Math.max(this.now, simTime)
    return this.takeOutput()
  }

  private handleEvent(): void {
    const { type, a, b } = this.events.current
    switch (type) {
      case EventType.SourceArrival: return onSourceArrival(this, a, b)
      case EventType.HealthCheck: return checkHealth(this, a)
      case EventType.Autoscale: return autoscale(this, a)
      case EventType.InstanceReady: return onInstanceReady(this, a, b)
      case EventType.FailoverDone: return finishFailover(this, a)
      case EventType.FaultEnd: return endFault(this, a)
      case EventType.Frame: {
        this.frames.push(recordFrame(this))
        this.events.push(this.now + FRAME_MICROS, EventType.Frame, 0, 0)
        return
      }
    }
    // The rest are about one call. Skip them if its row has been reused since.
    if (!this.calls.isCurrent(a, b)) return
    switch (type) {
      case EventType.Arrive: return this.onArrive(a)
      case EventType.Response: return onResponse(this, a)
      case EventType.Timeout: return onTimeout(this, a)
      case EventType.Retry: return launchCall(this, a)
      case EventType.Rejected: return onRejected(this, a)
      case EventType.WorkDone: return this.onWorkDone(a)
      case EventType.Redeliver: return redeliver(this, a)
    }
  }

  private onArrive(call: number): void {
    const index = this.calls.node[call]
    const node = this.nodes[index]
    node.frameArrivals++
    this.calls.arrivedAt[call] = this.now
    if (node.down && node.kind !== 'cache') return respond(this, call, Reason.Refused)
    switch (node.kind) {
      case 'loadBalancer': return arriveAtLoadBalancer(this, index, call)
      case 'service': return arriveAtService(this, index, call)
      case 'database': return arriveAtDatabase(this, index, call)
      case 'cache': return arriveAtCache(this, index, call)
      case 'queue': return arriveAtQueue(this, index, call)
      case 'externalApi': return arriveAtExternalApi(this, index, call)
      case 'source': return respond(this, call, Reason.NoRoute)
    }
  }

  private onWorkDone(call: number): void {
    // Killing an instance finishes its calls early, and this event is then out of date.
    if (this.calls.phase[call] !== Phase.Working) return
    const index = this.calls.node[call]
    switch (this.nodes[index].kind) {
      case 'service': return onServiceDone(this, index, call)
      case 'database': return onDatabaseDone(this, index, call)
      case 'cache': return onCacheRead(this, index, call)
      case 'externalApi': return onExternalApiDone(this, index, call)
    }
  }

  /** A downstream call made on behalf of `call` has its final result. */
  onDownstreamResult(call: number, reason: number): void {
    const index = this.calls.node[call]
    switch (this.nodes[index].kind) {
      case 'source': return onSourceResult(this, index, call, reason)
      case 'loadBalancer': return onLoadBalancerResult(this, call, reason)
      case 'service': return onServiceResult(this, index, call, reason)
      case 'cache': return onCacheResult(this, index, call, reason)
      case 'queue': return onQueueResult(this, index, call, reason)
    }
  }

  /** Schedules an event about a call after a delay. */
  scheduleCall(delay: number, type: number, call: number): void {
    this.events.push(this.now + delay, type, call, this.calls.generation[call])
  }

  record(event: Omit<SimEvent, 'time'>): void {
    this.log.push({ time: this.now, ...event })
  }

  private takeOutput(): FrameBatch {
    const { stride } = this.layout
    const data = new Float32Array(this.frames.length * stride)
    this.frames.forEach((frame, i) => data.set(frame, i * stride))
    const batch = {
      firstFrame: this.metrics.framesRecorded - this.frames.length,
      frameCount: this.frames.length,
      stride,
      data,
      events: this.log,
    }
    this.frames = []
    this.log = []
    return batch
  }

  snapshot(): EngineSnapshot {
    return {
      now: this.now,
      appliedFaults: this.appliedFaults,
      eventsProcessed: this.eventsProcessed,
      events: this.events.snapshot(),
      calls: this.calls.snapshot(),
      random: this.random.snapshot(),
      nodes: deepCopy(this.nodes),
      edges: deepCopy(this.edges),
      metrics: deepCopy(this.metrics),
    }
  }

  /** The design, seed and fault list stay as they are; only the state goes back. */
  restore(saved: EngineSnapshot): void {
    this.now = saved.now
    this.appliedFaults = saved.appliedFaults
    this.eventsProcessed = saved.eventsProcessed
    this.events.restore(saved.events)
    this.calls.restore(saved.calls)
    this.random.restore(saved.random)
    this.nodes = deepCopy(saved.nodes)
    this.edges = deepCopy(saved.edges)
    this.metrics = deepCopy(saved.metrics)
    this.frames = []
    this.log = []
  }

  /** The fault must be in the future. For a past one, restore an earlier snapshot first (see Runner). */
  addFault(fault: FaultEvent): void {
    if (fault.atSimTime <= this.now) throw new Error(`Fault ${fault.id} is in the past. Restore a snapshot first.`)
    if (this.faults.some((known) => known.id === fault.id)) return
    this.faults = [...this.faults, fault].sort(compareFaults)
  }

  totals(): RunTotals {
    return totals(this)
  }

  hash(): string {
    const hasher = new Hasher()
    hasher.plain(this.snapshot())
    return hasher.digest()
  }
}

export function compareFaults(a: FaultEvent, b: FaultEvent): number {
  return a.atSimTime - b.atSimTime || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}
