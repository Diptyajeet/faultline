import * as fc from 'fast-check'
import type { DesignEdge, DesignNode, DesignSnapshot, FaultEvent, FaultType, NodeKind } from '../src'
import { makeEdge, makeNode, secondsToMicros } from '../src'

/** Every kind of component, with settings that make most features take part. */
export const everything: DesignSnapshot = {
  nodes: [
    makeNode('users', 'source', { requestsPerSecond: 400, pattern: 'wave', peakMultiplier: 3, periodSeconds: 20 }),
    makeNode('balancer', 'loadBalancer', { strategy: 'leastConnections' }),
    makeNode('api-1', 'service', { autoscale: true, instances: 1, startupSeconds: 2, cooldownSeconds: 3 }),
    makeNode('api-2', 'service', { spread: 'fixed' }),
    makeNode('cache', 'cache', { mode: 'capacity', capacity: 200, expirySeconds: 5 }),
    makeNode('db', 'database', { replicas: 2, failoverSeconds: 2 }),
    makeNode('jobs', 'queue', { consumers: 4 }),
    makeNode('worker', 'service', { instances: 1, concurrency: 8 }),
    makeNode('mail', 'externalApi', { errorRate: 0.1, rateLimit: 200 }),
  ],
  edges: [
    makeEdge('users', 'balancer', { timeoutMs: 2000 }),
    makeEdge('balancer', 'api-1', { retries: 1, timeoutMs: 500 }),
    makeEdge('balancer', 'api-2', { retries: 1, timeoutMs: 500 }),
    makeEdge('api-1', 'cache', { breaker: true, jitterMs: 0.5 }),
    makeEdge('api-2', 'cache', { breaker: true, jitterMs: 0.5 }),
    makeEdge('cache', 'db', { retries: 2, backoffMs: 20, timeoutMs: 300, packetLoss: 0.001 }),
    makeEdge('api-2', 'jobs'),
    makeEdge('jobs', 'worker', { timeoutMs: 0, packetLoss: 0.001 }),
    makeEdge('worker', 'mail'),
  ],
}

export const manyFaults: FaultEvent[] = [
  { id: 'a', atSimTime: secondsToMicros(4), type: 'killInstance', target: 'db', params: {} },
  { id: 'b', atSimTime: secondsToMicros(7), type: 'trafficSpike', target: 'users', params: { multiplier: 4, durationMs: 4000 } },
  { id: 'c', atSimTime: secondsToMicros(9), type: 'addLatency', target: 'cache-db', params: { extraMs: 150, durationMs: 3000 } },
  { id: 'd', atSimTime: secondsToMicros(12), type: 'killComponent', target: 'api-1', params: { durationMs: 3000 } },
  { id: 'e', atSimTime: secondsToMicros(14), type: 'cutConnection', target: 'worker-mail', params: { durationMs: 2000 } },
  { id: 'f', atSimTime: secondsToMicros(15), type: 'cacheFlush', target: 'cache', params: {} },
  { id: 'g', atSimTime: secondsToMicros(16), type: 'heal', target: 'db', params: {} },
]

const share = (max: number) => fc.integer({ min: 0, max: 20 }).map((n) => (n / 20) * max)
const spread = fc.constantFrom('fixed' as const, 'natural' as const)

function anyNode(id: string, kind: NodeKind): fc.Arbitrary<DesignNode> {
  switch (kind) {
    case 'loadBalancer':
      return fc.record({ strategy: fc.constantFrom('roundRobin' as const, 'leastConnections' as const, 'random' as const), healthChecks: fc.boolean() })
        .map((config) => makeNode(id, kind, config))
    case 'service':
      return fc.record({ instances: fc.integer({ min: 1, max: 4 }), concurrency: fc.integer({ min: 1, max: 10 }),
        serviceTimeMs: fc.integer({ min: 0, max: 60 }), queueLimit: fc.constantFrom(0, 5, 50), autoscale: fc.boolean(),
        startupSeconds: fc.constantFrom(0, 1), cooldownSeconds: fc.constantFrom(0, 2), spread })
        .map((config) => makeNode(id, kind, config))
    case 'database':
      return fc.record({ connectionLimit: fc.integer({ min: 1, max: 10 }), replicas: fc.integer({ min: 0, max: 2 }),
        failoverSeconds: fc.constantFrom(0, 1), queueLimit: fc.constantFrom(0, 20), spread })
        .map((config) => makeNode(id, kind, config))
    case 'cache':
      return fc.record({ mode: fc.constantFrom('hitRate' as const, 'capacity' as const), capacity: fc.constantFrom(0, 5, 300),
        eviction: fc.constantFrom('lru' as const, 'fifo' as const), whenDown: fc.constantFrom('bypass' as const, 'fail' as const) })
        .map((config) => makeNode(id, kind, config))
    case 'queue':
      return fc.record({ capacity: fc.constantFrom(0, 10), consumers: fc.integer({ min: 1, max: 5 }), retryLimit: fc.integer({ min: 0, max: 3 }), deadLetterQueue: fc.boolean() })
        .map((config) => makeNode(id, kind, config))
    case 'externalApi':
      return fc.record({ errorRate: share(1), rateLimit: fc.constantFrom(0, 20), spread }).map((config) => makeNode(id, kind, config))
    case 'source':
      return fc.record({ requestsPerSecond: fc.integer({ min: 1, max: 150 }), readShare: share(1), periodSeconds: fc.constantFrom(2, 5),
        pattern: fc.constantFrom('steady' as const, 'ramp' as const, 'spike' as const, 'wave' as const) })
        .map((config) => makeNode(id, kind, config))
  }
}

const anyEdge = (from: string, to: string): fc.Arbitrary<DesignEdge> =>
  fc.record({ latencyMs: fc.integer({ min: 0, max: 20 }), jitterMs: fc.integer({ min: 0, max: 5 }), packetLoss: share(0.2),
    timeoutMs: fc.constantFrom(0, 50, 500), retries: fc.integer({ min: 0, max: 3 }), backoffMs: fc.constantFrom(0, 50),
    breaker: fc.boolean(), breakerOpenSeconds: fc.constantFrom(0, 1) })
    .map((config) => makeEdge(from, to, config))

/** Random designs without cycles: connections only go from earlier to later components. */
export const anyDesign: fc.Arbitrary<DesignSnapshot> = fc
  .array(fc.constantFrom<NodeKind>('loadBalancer', 'service', 'service', 'database', 'cache', 'queue', 'externalApi'), { minLength: 1, maxLength: 6 })
  .chain((kinds) => {
    const all: NodeKind[] = ['source', ...kinds]
    const id = (i: number) => `n${i}`
    const nodes = fc.tuple(...all.map((kind, i) => anyNode(id(i), kind)))
    const edges = fc.tuple(...kinds.map((_, i) => fc.nat({ max: i }).chain((from) => anyEdge(id(from), id(i + 1)))))
    return fc.record({ nodes, edges })
  })

const faultTypes: FaultType[] = ['killInstance', 'killComponent', 'addLatency', 'dropPackets', 'cutConnection', 'trafficSpike', 'cacheFlush', 'heal']

export const anyFaults = (design: DesignSnapshot, seconds: number): fc.Arbitrary<FaultEvent[]> =>
  fc.array(fc.record({
    atSimTime: fc.integer({ min: 0, max: secondsToMicros(seconds) }),
    type: fc.constantFrom(...faultTypes),
    target: fc.constantFrom(...design.nodes.map((node) => node.id), ...design.edges.map((edge) => edge.id)),
    params: fc.record({ durationMs: fc.integer({ min: 0, max: 3000 }), multiplier: fc.constantFrom(2, 5), dropRate: share(1) }, { requiredKeys: [] }),
  }), { maxLength: 6 }).map((faults) => faults.map((fault, i) => ({ ...fault, id: `f${i}` })))

export const anyRun = anyDesign.chain((design) =>
  fc.record({ design: fc.constant(design), faults: anyFaults(design, 8), seed: fc.integer() }))
