/** Goes up whenever a change could make an old run play differently. */
export const ENGINE_VERSION = '1.0.0'

export type TrafficPattern = 'steady' | 'ramp' | 'spike' | 'wave'
/** 'fixed' always takes the average time. 'natural' is exponential: mostly short, sometimes long. */
export type Spread = 'fixed' | 'natural'

export type SourceConfig = {
  requestsPerSecond: number
  pattern: TrafficPattern
  /** How many times the normal rate the pattern reaches. */
  peakMultiplier: number
  /** Length of one ramp, spike cycle or wave. */
  periodSeconds: number
  /** Share of requests that only read, 0 to 1. */
  readShare: number
  /** Number of different items that requests ask for. */
  keyCount: number
  keyPopularity: 'even' | 'skewed'
}

export type LoadBalancerConfig = {
  strategy: 'roundRobin' | 'leastConnections' | 'random'
  healthChecks: boolean
  healthCheckSeconds: number
}

export type ServiceConfig = {
  instances: number
  /** Requests one instance can work on at once. */
  concurrency: number
  serviceTimeMs: number
  spread: Spread
  /** Requests that may wait for a free slot. 0 means no limit. */
  queueLimit: number
  autoscale: boolean
  maxInstances: number
  /** Autoscaling aims for this share of busy slots, 0 to 1. */
  targetUtilisation: number
  startupSeconds: number
  cooldownSeconds: number
}

export type DatabaseConfig = {
  connectionLimit: number
  queueLimit: number
  readTimeMs: number
  writeTimeMs: number
  spread: Spread
  replicas: number
  replicationLagMs: number
  failoverSeconds: number
}

export type CacheConfig = {
  mode: 'hitRate' | 'capacity'
  hitRate: number
  /** Items that fit, in capacity mode. */
  capacity: number
  expirySeconds: number
  eviction: 'lru' | 'fifo'
  responseTimeMs: number
  /** What happens to requests when the cache is down. */
  whenDown: 'bypass' | 'fail'
}

export type QueueConfig = {
  /** Messages that may wait. 0 means no limit. */
  capacity: number
  consumers: number
  retryLimit: number
  redeliverySeconds: number
  deadLetterQueue: boolean
}

export type ExternalApiConfig = {
  latencyMs: number
  spread: Spread
  /** Share of calls that fail, 0 to 1. */
  errorRate: number
  /** Requests allowed each second. 0 means no limit. */
  rateLimit: number
}

export type ConfigByKind = {
  source: SourceConfig
  loadBalancer: LoadBalancerConfig
  service: ServiceConfig
  database: DatabaseConfig
  cache: CacheConfig
  queue: QueueConfig
  externalApi: ExternalApiConfig
}
export type NodeKind = keyof ConfigByKind

export type DesignNode = {
  [K in NodeKind]: { id: string; name: string; kind: K; config: ConfigByKind[K] }
}[NodeKind]

export type EdgeConfig = {
  latencyMs: number
  jitterMs: number
  /** Share of messages lost in each direction, 0 to 1. */
  packetLoss: number
  /** 0 means no timeout. */
  timeoutMs: number
  retries: number
  /** Wait before the first retry. It doubles each time, and half of it is random. */
  backoffMs: number
  breaker: boolean
  /** The breaker opens when this share of recent calls failed. */
  breakerThreshold: number
  breakerOpenSeconds: number
}

export type DesignEdge = { id: string; from: string; to: string; config: EdgeConfig }

export type DesignSnapshot = { nodes: readonly DesignNode[]; edges: readonly DesignEdge[] }

export type FaultType =
  | 'killInstance'
  | 'killComponent'
  | 'addLatency'
  | 'dropPackets'
  | 'cutConnection'
  | 'trafficSpike'
  | 'cacheFlush'
  /** Ends every fault on the target and brings back what was killed. */
  | 'heal'

export type FaultEvent = {
  id: string
  /** Simulated microseconds from the start of the run. */
  atSimTime: number
  type: FaultType
  /** Id of a component or connection. */
  target: string
  params: {
    /** The fault ends by itself after this long. Leave out for a lasting fault. */
    durationMs?: number
    extraMs?: number
    dropRate?: number
    multiplier?: number
  }
}

export const NodeStatus = { Healthy: 0, Strained: 1, Failing: 2, Down: 3, Recovering: 4 } as const
export const BreakerState = { Closed: 0, Open: 1, HalfOpen: 2 } as const

/** Why a call failed. */
export const Reason = {
  None: 0,
  Timeout: 1,
  Refused: 2,
  QueueFull: 3,
  BreakerOpen: 4,
  RateLimited: 5,
  RemoteError: 6,
  NoRoute: 7,
  Reset: 8,
} as const

export type SimEventType =
  | 'fault'
  | 'faultEnded'
  | 'status'
  | 'breaker'
  | 'failoverStarted'
  | 'failoverFinished'
  | 'scaled'
  | 'firstError'
  | 'deadLetter'

export type SimEvent = {
  time: number
  type: SimEventType
  /** Component or connection id. */
  target: string
  /** New status, breaker state, number of instances or failure reason. */
  value: number
  /** Previous status, for status events. */
  previous?: number
  faultType?: FaultType
  faultId?: string
}

/** Columns of one frame: first these for the whole system, then each component's, then each connection's. */
export const SystemColumn = {
  Created: 0,
  Completed: 1,
  Failed: 2,
  InProgress: 3,
  P50Ms: 4,
  P95Ms: 5,
  P99Ms: 6,
  MonthlyCost: 7,
} as const
export const SYSTEM_COLUMNS = 8

export const NodeColumn = {
  Arrivals: 0,
  Completed: 1,
  Failed: 2,
  QueueDepth: 3,
  /** Share of slots in use during the frame, 0 to 1. */
  Utilisation: 4,
  /** Instances, database servers or 1/0 for up/down. */
  Alive: 5,
  Status: 6,
  /** Cache hits, stale database reads, or dead-lettered messages. */
  Special: 7,
} as const
export const NODE_COLUMNS = 8

export const EdgeColumn = { Sent: 0, Succeeded: 1, Failed: 2, Breaker: 3 } as const
export const EDGE_COLUMNS = 4

export type FrameBatch = {
  /** Frame n covers the FRAME_MICROS up to (n + 1) * FRAME_MICROS. */
  firstFrame: number
  frameCount: number
  /** Numbers in one frame. */
  stride: number
  data: Float32Array
  events: SimEvent[]
}

/** Where each component and connection sits in a frame. Ids are in sorted order. */
export type FrameLayout = { nodeIds: string[]; edgeIds: string[]; stride: number }

export type RunTotals = {
  created: number
  completed: number
  failed: number
  inProgress: number
  p50Ms: number
  p95Ms: number
  p99Ms: number
  /** Average over the run. */
  monthlyCost: number
  staleReads: number
  eventsProcessed: number
}
