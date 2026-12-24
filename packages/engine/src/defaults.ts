import type { ConfigByKind, DesignEdge, DesignNode, EdgeConfig, NodeKind } from './types'

/** Sensible starting values for new components. */
export const DEFAULT_CONFIG: { readonly [K in NodeKind]: Readonly<ConfigByKind[K]> } = {
  source: {
    requestsPerSecond: 200, pattern: 'steady', peakMultiplier: 5, periodSeconds: 60,
    readShare: 0.8, keyCount: 1000, keyPopularity: 'skewed',
  },
  loadBalancer: { strategy: 'roundRobin', healthChecks: true, healthCheckSeconds: 2 },
  service: {
    instances: 2, concurrency: 16, serviceTimeMs: 20, spread: 'natural', queueLimit: 100, autoscale: false,
    maxInstances: 8, targetUtilisation: 0.6, startupSeconds: 10, cooldownSeconds: 10,
  },
  database: {
    connectionLimit: 40, queueLimit: 200, readTimeMs: 5, writeTimeMs: 12, spread: 'natural',
    replicas: 0, replicationLagMs: 100, failoverSeconds: 5,
  },
  cache: {
    mode: 'hitRate', hitRate: 0.8, capacity: 500, expirySeconds: 30, eviction: 'lru',
    responseTimeMs: 1, whenDown: 'bypass',
  },
  queue: { capacity: 10000, consumers: 10, retryLimit: 3, redeliverySeconds: 1, deadLetterQueue: true },
  externalApi: { latencyMs: 80, spread: 'natural', errorRate: 0.01, rateLimit: 0 },
}

export const DEFAULT_EDGE: Readonly<EdgeConfig> = {
  latencyMs: 1, jitterMs: 0, packetLoss: 0, timeoutMs: 1000, retries: 0, backoffMs: 100,
  breaker: false, breakerThreshold: 0.5, breakerOpenSeconds: 5,
}

/** Short ways to write a design in code. */
export function makeNode<K extends NodeKind>(id: string, kind: K, config: Partial<ConfigByKind[K]> = {}, name = id): DesignNode {
  // TypeScript cannot follow that `kind` and `config` belong together here; the signature guarantees it.
  return { id, name, kind, config: { ...DEFAULT_CONFIG[kind], ...config } } as unknown as DesignNode
}

export function makeEdge(from: string, to: string, config: Partial<EdgeConfig> = {}): DesignEdge {
  return { id: `${from}-${to}`, from, to, config: { ...DEFAULT_EDGE, ...config } }
}
