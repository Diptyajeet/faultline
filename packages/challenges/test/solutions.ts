import type { ConfigByKind, DesignEdge, EdgeConfig, NodeKind } from '@faultline/engine'
import { makeEdge, makeNode } from '@faultline/engine'
import type { Design, PlacedNode } from '@faultline/shared'
import { findChallenge } from '../src'

/** One known solution for each challenge. They prove that every challenge can be solved within its budget. */
type Changes = {
  nodes?: Record<string, object>
  edges?: Record<string, Partial<EdgeConfig>>
  add?: PlacedNode[]
  connect?: DesignEdge[]
  disconnect?: string[]
}

export function change(id: string, { nodes = {}, edges = {}, add = [], connect = [], disconnect = [] }: Changes): Design {
  const { start } = findChallenge(id)!
  return {
    nodes: [...start.nodes.map((node) => ({ ...node, config: { ...node.config, ...nodes[node.id] } }) as PlacedNode), ...add],
    edges: [...start.edges.filter((edge) => !disconnect.includes(edge.id)).map((edge) => ({ ...edge, config: { ...edge.config, ...edges[edge.id] } })), ...connect],
  }
}
const extra = <K extends NodeKind>(id: string, kind: K, config: Partial<ConfigByKind[K]> = {}): PlacedNode => ({ ...makeNode(id, kind, config), x: 400, y: 260 })

export const SOLUTIONS: Record<string, Design> = {
  'one-database': change('one-database', { nodes: { orders: { replicas: 1 } } }),
  'ten-times': change('ten-times', {
    nodes: { site: { instances: 5, concurrency: 16 }, articles: { connectionLimit: 16 } },
    add: [extra('cache', 'cache', { mode: 'capacity', capacity: 800, expirySeconds: 300 })],
    connect: [makeEdge('site', 'cache'), makeEdge('cache', 'articles')],
    disconnect: ['site-articles'],
  }),
  'retry-storm': change('retry-storm', {
    edges: { 'app-gateway': { retries: 0 }, 'gateway-orders': { retries: 0 }, 'orders-store': { retries: 0, breaker: true, breakerOpenSeconds: 1 } },
    nodes: { store: { queueLimit: 40 } },
  }),
  'absorb-the-spike': change('absorb-the-spike', {
    nodes: { encoder: { instances: 4, concurrency: 8 } },
    add: [extra('jobs', 'queue', { consumers: 24 })],
    connect: [makeEdge('api', 'jobs'), makeEdge('jobs', 'encoder', { timeoutMs: 5000 })],
    disconnect: ['api-encoder'],
  }),
  'cold-cache': change('cold-cache', { nodes: { library: { connectionLimit: 24, queueLimit: 200 }, api: { instances: 4 } } }),
  'silent-partner': change('silent-partner', {
    add: [extra('outbox', 'queue', { consumers: 20, retryLimit: 20, redeliverySeconds: 2 }), extra('sender', 'service', { instances: 1, concurrency: 20, serviceTimeMs: 15 })],
    connect: [makeEdge('shop', 'outbox'), makeEdge('outbox', 'sender', { timeoutMs: 3000 }), makeEdge('sender', 'email')],
    disconnect: ['shop-email'],
    nodes: { shop: { instances: 1 } },
  }),
}
