import type { ConfigByKind, DesignEdge, NodeKind } from '@faultline/engine'
import { makeEdge, makeNode } from '@faultline/engine'
import type { Design, PlacedNode } from './schema'

const place = <K extends NodeKind>(id: string, kind: K, name: string, x: number, y: number, config: Partial<ConfigByKind[K]> = {}): PlacedNode =>
  ({ ...makeNode(id, kind, config, name), x, y })

export type Template = { id: string; name: string; summary: string; design: Design }

const shopEdges: DesignEdge[] = [
  makeEdge('users', 'balancer', { timeoutMs: 3000 }),
  makeEdge('balancer', 'shop-a', { timeoutMs: 2500 }),
  makeEdge('balancer', 'shop-b', { timeoutMs: 2500 }),
  makeEdge('shop-a', 'orders', { timeoutMs: 2000 }),
  makeEdge('shop-b', 'orders', { timeoutMs: 2000 }),
]

/** The landing page's system: everything depends on a single database. */
export const shopDesign: Design = {
  nodes: [
    place('users', 'source', 'Shoppers', 0, 130, { requestsPerSecond: 240 }),
    place('balancer', 'loadBalancer', 'Front door', 270, 130),
    place('shop-a', 'service', 'Shop A', 540, 30, { instances: 2, concurrency: 20, serviceTimeMs: 15 }),
    place('shop-b', 'service', 'Shop B', 540, 230, { instances: 2, concurrency: 20, serviceTimeMs: 15 }),
    place('orders', 'database', 'Orders', 810, 130, { connectionLimit: 30 }),
  ],
  edges: shopEdges,
}

export const TEMPLATES: Template[] = [
  { id: 'shop', name: 'Online shop', summary: 'A balancer, two services and one database', design: shopDesign },
  {
    id: 'cached', name: 'Cached reads', summary: 'A cache protects a small database',
    design: {
      nodes: [
        place('users', 'source', 'Readers', 0, 100, { requestsPerSecond: 600, readShare: 0.95 }),
        place('api', 'service', 'Articles', 270, 100, { instances: 3, concurrency: 32, serviceTimeMs: 10 }),
        place('cache', 'cache', 'Cache', 540, 100, { hitRate: 0.9 }),
        place('db', 'database', 'Library', 810, 100, { connectionLimit: 10, readTimeMs: 20 }),
      ],
      edges: [makeEdge('users', 'api', { timeoutMs: 3000 }), makeEdge('api', 'cache'), makeEdge('cache', 'db')],
    },
  },
  {
    id: 'jobs', name: 'Background work', summary: 'A queue feeds a slow worker',
    design: {
      nodes: [
        place('users', 'source', 'Uploads', 0, 100, { requestsPerSecond: 60, readShare: 0 }),
        place('api', 'service', 'Upload API', 270, 100, { serviceTimeMs: 10 }),
        place('jobs', 'queue', 'Jobs', 540, 100, { consumers: 20 }),
        place('worker', 'service', 'Encoder', 810, 100, { instances: 2, concurrency: 10, serviceTimeMs: 250 }),
        place('mail', 'externalApi', 'Email', 1080, 100),
      ],
      edges: [makeEdge('users', 'api'), makeEdge('api', 'jobs'), makeEdge('jobs', 'worker', { timeoutMs: 5000 }), makeEdge('worker', 'mail', { retries: 2 })],
    },
  },
]
