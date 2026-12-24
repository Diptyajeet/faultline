import type { DesignSnapshot } from '../src'
import { makeEdge, makeNode } from '../src'

/** A web shop under heavy, steady load: about 4,000 requests a second through 12 components. */
export const benchDesign: DesignSnapshot = {
  nodes: [
    makeNode('users', 'source', { requestsPerSecond: 4000 }),
    makeNode('lb', 'loadBalancer'),
    ...['a', 'b', 'c', 'd'].map((id) => makeNode(`api-${id}`, 'service', { instances: 4, concurrency: 32 })),
    makeNode('cache', 'cache', { mode: 'capacity', capacity: 500 }),
    makeNode('db', 'database', { replicas: 2, connectionLimit: 60 }),
    makeNode('jobs', 'queue', { consumers: 100 }),
    makeNode('worker', 'service', { instances: 4, concurrency: 40 }),
    makeNode('pay', 'externalApi', { latencyMs: 20 }),
  ],
  edges: [
    makeEdge('users', 'lb'),
    ...['a', 'b', 'c', 'd'].flatMap((id) => [makeEdge('lb', `api-${id}`, { retries: 1 }), makeEdge(`api-${id}`, 'cache', { breaker: true })]),
    makeEdge('cache', 'db', { retries: 1 }),
    makeEdge('api-a', 'jobs'),
    makeEdge('jobs', 'worker'),
    makeEdge('worker', 'pay'),
  ],
}
