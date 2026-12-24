import type { ConfigByKind, EdgeConfig, NodeKind } from '@faultline/engine'

/**
 * Every setting is described once, here. The inspector draws its controls from
 * this table and the schema takes its limits from it, so they cannot disagree.
 */
export type NumberField = {
  type: 'number'
  label: string
  min: number
  max: number
  /** Whole numbers only. */
  whole?: boolean
  /** Stored from 0 to 1 but shown as 0 to 100%. */
  percent?: boolean
  unit?: string
  help?: string
  /** What 0 means, when it is special. */
  zero?: string
}
export type ChoiceField = { type: 'choice'; label: string; options: Record<string, string>; help?: string }
export type SwitchField = { type: 'switch'; label: string; help?: string }
type Shown<C> = { showIf?: (config: C) => boolean }
export type Field<C = never> = (NumberField | ChoiceField | SwitchField) & Shown<C>
export type FieldsOf<C> = { [K in keyof C]: Field<C> }

const spread: ChoiceField = {
  type: 'choice', label: 'Time varies', options: { natural: 'Naturally', fixed: 'Never' },
  help: 'Naturally: most are quick and a few are slow.',
}

export const NODE_FIELDS: { [K in NodeKind]: FieldsOf<ConfigByKind[K]> } = {
  source: {
    requestsPerSecond: { type: 'number', label: 'Requests', min: 0, max: 5000, unit: 'per second' },
    pattern: { type: 'choice', label: 'Pattern', options: { steady: 'Steady', ramp: 'Ramp up', spike: 'Spikes', wave: 'Daily wave' } },
    peakMultiplier: { type: 'number', label: 'Peak', min: 1, max: 20, unit: 'x normal', showIf: (c) => c.pattern !== 'steady' },
    periodSeconds: { type: 'number', label: 'Period', min: 1, max: 600, unit: 's', showIf: (c) => c.pattern !== 'steady' },
    readShare: { type: 'number', label: 'Reads', min: 0, max: 1, percent: true, help: 'The rest are writes, which caches and replicas cannot answer.' },
    keyCount: { type: 'number', label: 'Different items', min: 1, max: 10000, whole: true },
    keyPopularity: { type: 'choice', label: 'Popularity', options: { skewed: 'A few are popular', even: 'All equal' } },
  },
  loadBalancer: {
    strategy: { type: 'choice', label: 'Strategy', options: { roundRobin: 'Round robin', leastConnections: 'Least connections', random: 'Random' } },
    healthChecks: { type: 'switch', label: 'Health checks', help: 'Stops sending traffic to a dead target.' },
    healthCheckSeconds: { type: 'number', label: 'Check every', min: 0.5, max: 60, unit: 's', showIf: (c) => c.healthChecks },
  },
  service: {
    instances: { type: 'number', label: 'Instances', min: 1, max: 50, whole: true },
    concurrency: { type: 'number', label: 'Slots per instance', min: 1, max: 500, whole: true, help: 'Requests one instance can work on at once. A slot stays taken while waiting for a database.' },
    serviceTimeMs: { type: 'number', label: 'Own work', min: 0, max: 10000, unit: 'ms' },
    spread,
    queueLimit: { type: 'number', label: 'Waiting line', min: 0, max: 100000, whole: true, zero: 'No limit' },
    autoscale: { type: 'switch', label: 'Autoscaling' },
    maxInstances: { type: 'number', label: 'At most', min: 1, max: 50, whole: true, unit: 'instances', showIf: (c) => c.autoscale },
    targetUtilisation: { type: 'number', label: 'Aim for', min: 0.1, max: 0.95, percent: true, unit: 'busy', showIf: (c) => c.autoscale },
    startupSeconds: { type: 'number', label: 'Start-up time', min: 0, max: 300, unit: 's', showIf: (c) => c.autoscale },
    cooldownSeconds: { type: 'number', label: 'Cooldown', min: 0, max: 600, unit: 's', showIf: (c) => c.autoscale },
  },
  database: {
    connectionLimit: { type: 'number', label: 'Connections', min: 1, max: 1000, whole: true, help: 'Queries one server can run at once.' },
    queueLimit: { type: 'number', label: 'Waiting line', min: 0, max: 100000, whole: true, zero: 'No limit' },
    readTimeMs: { type: 'number', label: 'Read time', min: 0, max: 10000, unit: 'ms' },
    writeTimeMs: { type: 'number', label: 'Write time', min: 0, max: 10000, unit: 'ms' },
    spread,
    replicas: { type: 'number', label: 'Read replicas', min: 0, max: 5, whole: true, help: 'They share the reads, and one takes over if the primary dies.' },
    replicationLagMs: { type: 'number', label: 'Replication lag', min: 0, max: 60000, unit: 'ms', showIf: (c) => c.replicas > 0 },
    failoverSeconds: { type: 'number', label: 'Failover time', min: 0, max: 300, unit: 's', showIf: (c) => c.replicas > 0 },
  },
  cache: {
    mode: { type: 'choice', label: 'Hits come from', options: { hitRate: 'A fixed rate', capacity: 'Real storage' } },
    hitRate: { type: 'number', label: 'Hit rate', min: 0, max: 1, percent: true, showIf: (c) => c.mode === 'hitRate' },
    capacity: { type: 'number', label: 'Capacity', min: 0, max: 10000, whole: true, unit: 'items', showIf: (c) => c.mode === 'capacity' },
    expirySeconds: { type: 'number', label: 'Expires after', min: 1, max: 3600, unit: 's', help: 'With a fixed rate, this is also how long the cache needs to fill after a flush.' },
    eviction: { type: 'choice', label: 'When full, drop', options: { lru: 'Least recently used', fifo: 'Oldest' }, showIf: (c) => c.mode === 'capacity' },
    responseTimeMs: { type: 'number', label: 'Response time', min: 0, max: 1000, unit: 'ms' },
    whenDown: { type: 'choice', label: 'When it is down', options: { bypass: 'Go to the database', fail: 'Fail' } },
  },
  queue: {
    capacity: { type: 'number', label: 'Capacity', min: 0, max: 1000000, whole: true, unit: 'messages', zero: 'No limit' },
    consumers: { type: 'number', label: 'Consumers', min: 1, max: 500, whole: true, help: 'Messages delivered at the same time.' },
    retryLimit: { type: 'number', label: 'Retries', min: 0, max: 20, whole: true },
    redeliverySeconds: { type: 'number', label: 'Retry after', min: 0.1, max: 300, unit: 's' },
    deadLetterQueue: { type: 'switch', label: 'Dead-letter queue', help: 'Keeps messages that failed every retry instead of losing them.' },
  },
  externalApi: {
    latencyMs: { type: 'number', label: 'Response time', min: 0, max: 60000, unit: 'ms' },
    spread,
    errorRate: { type: 'number', label: 'Errors', min: 0, max: 1, percent: true },
    rateLimit: { type: 'number', label: 'Rate limit', min: 0, max: 10000, unit: 'per second', zero: 'No limit' },
  },
}

export const EDGE_FIELDS: FieldsOf<EdgeConfig> = {
  latencyMs: { type: 'number', label: 'Latency', min: 0, max: 10000, unit: 'ms' },
  jitterMs: { type: 'number', label: 'Jitter', min: 0, max: 10000, unit: 'ms' },
  packetLoss: { type: 'number', label: 'Packet loss', min: 0, max: 1, percent: true },
  timeoutMs: { type: 'number', label: 'Timeout', min: 0, max: 120000, unit: 'ms', zero: 'None' },
  retries: { type: 'number', label: 'Retries', min: 0, max: 10, whole: true },
  backoffMs: { type: 'number', label: 'First backoff', min: 0, max: 60000, unit: 'ms', zero: 'None', help: 'Doubles with each retry. Half of it is random.', showIf: (c) => c.retries > 0 },
  breaker: { type: 'switch', label: 'Circuit breaker', help: 'Stops calling a target that keeps failing.' },
  breakerThreshold: { type: 'number', label: 'Opens at', min: 0.05, max: 1, percent: true, unit: 'failures', showIf: (c) => c.breaker },
  breakerOpenSeconds: { type: 'number', label: 'Stays open', min: 0.5, max: 300, unit: 's', showIf: (c) => c.breaker },
}

export const KIND_INFO: { [K in NodeKind]: { label: string; summary: string } } = {
  source: { label: 'Traffic', summary: 'People sending requests' },
  loadBalancer: { label: 'Load balancer', summary: 'Shares requests between targets' },
  service: { label: 'Service', summary: 'Runs your code on instances' },
  database: { label: 'Database', summary: 'Stores data, with optional replicas' },
  cache: { label: 'Cache', summary: 'Answers repeated reads quickly' },
  queue: { label: 'Queue', summary: 'Keeps work for later' },
  externalApi: { label: 'External API', summary: "Somebody else's service" },
}
export const NODE_KINDS = Object.keys(KIND_INFO) as NodeKind[]

/** Limits a number to its field's range, so the interface can never store an invalid one. */
export function clampField(field: NumberField, value: number): number {
  const limited = Math.min(field.max, Math.max(field.min, value))
  return field.whole ? Math.round(limited) : limited
}
