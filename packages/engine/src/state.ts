import type { DesignNode } from './types'
import type { WaitingLine } from './waiting-line'
import { createLine } from './waiting-line'

/** A service instance or a database server. */
export type Server = { state: number; busy: number }
export const ServerState = { Off: 0, Starting: 1, Ready: 2, Draining: 3, Dead: 4 } as const

/** Counters that every component keeps. The `frame` ones go back to zero after each frame. */
type Common = {
  /** Positions in the fault list of the faults that act on this component now. */
  activeFaults: number[]
  down: boolean
  extraLatency: number
  frameArrivals: number
  frameCompleted: number
  frameFailed: number
  frameSpecial: number
  /** Finished and failed calls in this second and the one before, for the status. */
  recentCompleted: number
  recentFailed: number
  previousCompleted: number
  previousFailed: number
  status: number
  statusSince: number
  /** Sum over time of slots in use, for utilisation. */
  busySlots: number
  busyArea: number
  busyChangedAt: number
  areaAtLastFrame: number
  /** Utilisation, smoothed over about half a second. */
  load: number
  /** For checking against queueing theory. */
  totalStarted: number
  totalWait: number
}

export type SourceState = Common & { kind: 'source'; arrivalEpoch: number; multiplier: number; nextEdge: number }
export type LoadBalancerState = Common & { kind: 'loadBalancer'; nextEdge: number }
export type ServiceState = Common & {
  kind: 'service'
  line: WaitingLine
  servers: Server[]
  /** Instances that should be running. */
  wanted: number
  lastScaledAt: number
  areaAtLastCheck: number
}
export type DatabaseState = Common & {
  kind: 'database'
  /** One waiting line for each server. */
  lines: WaitingLine[]
  servers: Server[]
  primary: number
  failingOver: boolean
  nextReplica: number
  /** When each item was last written. Used to find stale reads from replicas. */
  lastWrite: Float64Array
}
export type CacheState = Common & {
  kind: 'cache'
  /** Item to expiry time, oldest first. */
  items: Map<number, number>
  flushedAt: number
}
export type QueueState = Common & { kind: 'queue'; line: WaitingLine; delivering: number; deadLetters: number; waitingAgain: number }
export type ExternalApiState = Common & { kind: 'externalApi'; tokens: number; tokensAt: number }

export type NodeState =
  | SourceState
  | LoadBalancerState
  | ServiceState
  | DatabaseState
  | CacheState
  | QueueState
  | ExternalApiState

export type EdgeState = {
  activeFaults: number[]
  extraLatency: number
  dropRate: number
  cut: boolean
  /** Attempts whose caller is still waiting. */
  outstanding: number
  /** The load balancer's opinion of the target. */
  looksHealthy: boolean
  breaker: number
  breakerSince: number
  windowStart: number
  windowCalls: number
  windowFailures: number
  probesRunning: number
  frameSent: number
  frameSucceeded: number
  frameFailed: number
}

export function createEdgeState(): EdgeState {
  return {
    activeFaults: [], extraLatency: 0, dropRate: 0, cut: false, outstanding: 0, looksHealthy: true,
    breaker: 0, breakerSince: 0, windowStart: 0, windowCalls: 0, windowFailures: 0, probesRunning: 0,
    frameSent: 0, frameSucceeded: 0, frameFailed: 0,
  }
}

export function createNodeState(node: DesignNode, keyCount: number): NodeState {
  const common: Common = {
    activeFaults: [], down: false, extraLatency: 0,
    frameArrivals: 0, frameCompleted: 0, frameFailed: 0, frameSpecial: 0,
    recentCompleted: 0, recentFailed: 0, previousCompleted: 0, previousFailed: 0,
    status: 0, statusSince: 0, busySlots: 0, busyArea: 0, busyChangedAt: 0, areaAtLastFrame: 0, load: 0,
    totalStarted: 0, totalWait: 0,
  }
  const ready = (count: number): Server[] => Array.from({ length: count }, () => ({ state: ServerState.Ready, busy: 0 }))
  switch (node.kind) {
    case 'source':
      return { ...common, kind: 'source', arrivalEpoch: 0, multiplier: 1, nextEdge: 0 }
    case 'loadBalancer':
      return { ...common, kind: 'loadBalancer', nextEdge: 0 }
    case 'service':
      return {
        ...common, kind: 'service', line: createLine(), servers: ready(node.config.instances),
        wanted: node.config.instances, lastScaledAt: -1e15, areaAtLastCheck: 0,
      }
    case 'database': {
      const count = 1 + node.config.replicas
      return {
        ...common, kind: 'database', lines: Array.from({ length: count }, createLine), servers: ready(count),
        primary: 0, failingOver: false, nextReplica: 0,
        lastWrite: new Float64Array(node.config.replicas > 0 ? keyCount : 0).fill(-1e15),
      }
    }
    case 'cache':
      return { ...common, kind: 'cache', items: new Map(), flushedAt: -1e15 }
    case 'queue':
      return { ...common, kind: 'queue', line: createLine(), delivering: 0, deadLetters: 0, waitingAgain: 0 }
    case 'externalApi':
      return { ...common, kind: 'externalApi', tokens: node.config.rateLimit, tokensAt: 0 }
  }
}
