import type { ConfigByKind, NodeKind } from '@faultline/engine'
import { makeEdge, makeNode } from '@faultline/engine'
import type { PlacedNode } from '@faultline/shared'
import type { Challenge, Requirement } from './types'

const place = <K extends NodeKind>(id: string, kind: K, name: string, x: number, y: number, config: Partial<ConfigByKind[K]> = {}): PlacedNode =>
  ({ ...makeNode(id, kind, config, name), x, y })

const service = (text: string, serviceTimeMs: number): Requirement =>
  ({ text: `${text} (a service with at least ${serviceTimeMs} ms of own work)`, isMetBy: (node) => node.kind === 'service' && node.config.serviceTimeMs >= serviceTimeMs })
const database = (readTimeMs: number, writeTimeMs: number): Requirement => ({
  text: `a database (reads take at least ${readTimeMs} ms, writes ${writeTimeMs} ms)`,
  isMetBy: (node) => node.kind === 'database' && node.config.readTimeMs >= readTimeMs && node.config.writeTimeMs >= writeTimeMs,
})
const isKind = (kind: NodeKind) => (node: PlacedNode): boolean => node.kind === kind

export const CHALLENGES: Challenge[] = [
  {
    id: 'one-database',
    title: 'The database dies',
    summary: 'Ten seconds in, a database server is gone for good.',
    story: 'A small shop runs on one database server. After ten seconds that server dies and does not come back. Keep most orders flowing.',
    hint: 'What could take over when a server dies?',
    start: {
      nodes: [
        place('users', 'source', 'Shoppers', 0, 100, { requestsPerSecond: 200 }),
        place('shop', 'service', 'Shop', 270, 100, { instances: 2, concurrency: 20, serviceTimeMs: 15 }),
        place('orders', 'database', 'Orders', 540, 100, { connectionLimit: 30 }),
      ],
      edges: [makeEdge('users', 'shop', { timeoutMs: 3000 }), makeEdge('shop', 'orders', { timeoutMs: 1000 })],
    },
    seconds: 40,
    goals: { success: 0.85, budget: 140 },
    faults: [{ second: 10, type: 'killInstance', hits: isKind('database') }],
    required: [service('the shop', 15), database(5, 12)],
  },
  {
    id: 'ten-times',
    title: 'Ten times the traffic',
    summary: 'A link goes viral, and the budget stays at $200.',
    story: 'Your article is on the front page of a big site. After ten seconds, ten times as many readers arrive. You may spend $200 a month.',
    hint: 'Most requests read the same few things.',
    start: {
      nodes: [
        place('readers', 'source', 'Readers', 0, 100, { requestsPerSecond: 100, readShare: 0.95 }),
        place('site', 'service', 'Site', 270, 100, { instances: 1, concurrency: 16, serviceTimeMs: 10 }),
        place('articles', 'database', 'Articles', 540, 100, { connectionLimit: 10, readTimeMs: 20 }),
      ],
      edges: [makeEdge('readers', 'site', { timeoutMs: 2000 }), makeEdge('site', 'articles')],
    },
    seconds: 40,
    goals: { success: 0.98, p95Ms: 300, budget: 200 },
    faults: [{ second: 10, type: 'trafficSpike', hits: isKind('source'), params: { multiplier: 10, durationMs: 25_000 } }],
    required: [service('the site', 10), database(20, 12)],
  },
  {
    id: 'retry-storm',
    title: 'Stop the retry storm',
    summary: 'Five slow seconds turn into an outage that never ends.',
    story: 'The database is slow for only five seconds. But everyone retries at once and without waiting, and the system never gets up again. Bring it back after the slow phase.',
    hint: 'Each retry is one more request. Who multiplies them, and who could stop asking for a while?',
    start: {
      nodes: [
        place('app', 'source', 'App', 0, 100, { requestsPerSecond: 300 }),
        place('gateway', 'service', 'Gateway', 270, 100, { instances: 3, concurrency: 40, serviceTimeMs: 5 }),
        place('orders', 'service', 'Orders', 540, 100, { instances: 3, concurrency: 30, serviceTimeMs: 10 }),
        place('store', 'database', 'Store', 810, 100, { connectionLimit: 8, readTimeMs: 12, writeTimeMs: 20, queueLimit: 0 }),
      ],
      edges: [
        makeEdge('app', 'gateway', { timeoutMs: 1000, retries: 3, backoffMs: 0 }),
        makeEdge('gateway', 'orders', { timeoutMs: 500, retries: 3, backoffMs: 0 }),
        makeEdge('orders', 'store', { timeoutMs: 200, retries: 3, backoffMs: 0 }),
      ],
    },
    seconds: 45,
    goals: { success: 0.8, budget: 160 },
    faults: [{ second: 10, type: 'addLatency', hits: isKind('database'), params: { extraMs: 400, durationMs: 5000 } }],
    required: [service('the gateway', 5), service('the orders service', 10), database(12, 20)],
  },
  {
    id: 'absorb-the-spike',
    title: 'Absorb the spike',
    summary: 'Everyone uploads at once, and encoding is slow.',
    story: 'Encoding a video takes a quarter of a second. When everybody uploads in the same moment, uploads fail. Accept them all, and finish the work before the end.',
    hint: 'Does the visitor have to wait until the work is done?',
    start: {
      nodes: [
        place('uploads', 'source', 'Uploads', 0, 100, { requestsPerSecond: 20, readShare: 0 }),
        place('api', 'service', 'Upload API', 270, 100, { instances: 1, concurrency: 30, serviceTimeMs: 10 }),
        place('encoder', 'service', 'Encoder', 540, 100, { instances: 2, concurrency: 8, serviceTimeMs: 250 }),
      ],
      edges: [makeEdge('uploads', 'api', { timeoutMs: 3000 }), makeEdge('api', 'encoder', { timeoutMs: 2500 })],
    },
    seconds: 60,
    goals: { success: 0.99, p95Ms: 200, leftInQueues: 10, budget: 90 },
    faults: [{ second: 10, type: 'trafficSpike', hits: isKind('source'), params: { multiplier: 8, durationMs: 8000 } }],
    required: [service('the upload API', 10), service('the encoder', 250)],
  },
  {
    id: 'cold-cache',
    title: 'The cold cache',
    summary: 'Somebody empties the cache at the busiest moment.',
    story: 'A cache answers nearly everything, so nobody noticed how small the database is. Then somebody empties the cache, and every reader goes to the database at once.',
    hint: 'The system must also work when the cache is empty.',
    start: {
      nodes: [
        place('readers', 'source', 'Readers', 0, 100, { requestsPerSecond: 800, readShare: 0.98 }),
        place('api', 'service', 'API', 270, 100, { instances: 3, concurrency: 40, serviceTimeMs: 5 }),
        place('cache', 'cache', 'Cache', 540, 100, { hitRate: 0.8, expirySeconds: 30 }),
        place('library', 'database', 'Library', 810, 100, { connectionLimit: 6, readTimeMs: 20, queueLimit: 100 }),
      ],
      edges: [makeEdge('readers', 'api', { timeoutMs: 1000 }), makeEdge('api', 'cache', { timeoutMs: 800 }), makeEdge('cache', 'library', { timeoutMs: 600 })],
    },
    seconds: 45,
    goals: { success: 0.97, p95Ms: 400, budget: 180 },
    faults: [{ second: 10, type: 'cacheFlush', hits: isKind('cache') }],
    required: [service('the API', 5), database(20, 12)],
  },
  {
    id: 'silent-partner',
    title: 'The silent partner',
    summary: 'The email provider stops answering for fifteen seconds.',
    story: 'Every order sends an email through another company. Their service disappears for fifteen seconds. No order may fail, and every email must go out in the end.',
    hint: 'An email may arrive a little later. An order may not.',
    start: {
      nodes: [
        place('orders', 'source', 'Orders', 0, 100, { requestsPerSecond: 60, readShare: 0 }),
        place('shop', 'service', 'Shop', 270, 100, { instances: 2, concurrency: 20, serviceTimeMs: 15 }),
        place('email', 'externalApi', 'Email provider', 540, 100, { latencyMs: 80, errorRate: 0.01 }),
      ],
      edges: [makeEdge('orders', 'shop', { timeoutMs: 3000 }), makeEdge('shop', 'email', { timeoutMs: 1000 })],
    },
    seconds: 60,
    goals: { success: 0.995, leftInQueues: 20, budget: 70 },
    faults: [
      { second: 10, type: 'killComponent', hits: isKind('externalApi') },
      { second: 25, type: 'heal', hits: isKind('externalApi') },
    ],
    required: [service('the shop', 15), {
      text: 'the email provider (80 ms, 1% errors)',
      isMetBy: (node) => node.kind === 'externalApi' && node.config.latencyMs >= 80 && node.config.errorRate >= 0.01,
    }],
  },
]

export const findChallenge = (id: string): Challenge | undefined => CHALLENGES.find((challenge) => challenge.id === id)
