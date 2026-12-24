import { ServerState } from './state'
import type { NodeState } from './state'
import type { DesignNode } from './types'

/**
 * Rough monthly prices in dollars, chosen to be simple and to rank designs
 * sensibly. They are not the prices of any real provider.
 */
export const PRICES = {
  loadBalancer: 18,
  serviceInstance: 8,
  servicePerSlot: 0.25,
  databaseServer: 30,
  databasePerConnection: 0.5,
  cache: 12,
  cachePerThousandItems: 2,
  queue: 5,
  queuePerConsumer: 1,
} as const

export function monthlyCost(node: DesignNode, state?: NodeState): number {
  switch (node.kind) {
    case 'source':
    case 'externalApi':
      return 0
    case 'loadBalancer':
      return PRICES.loadBalancer
    case 'service': {
      const running = state?.kind === 'service'
        ? state.servers.filter((server) => server.state !== ServerState.Off && server.state !== ServerState.Dead).length
        : node.config.instances
      return running * (PRICES.serviceInstance + PRICES.servicePerSlot * node.config.concurrency)
    }
    case 'database':
      return (1 + node.config.replicas) * (PRICES.databaseServer + PRICES.databasePerConnection * node.config.connectionLimit)
    case 'cache':
      return PRICES.cache + (node.config.mode === 'capacity' ? (PRICES.cachePerThousandItems * node.config.capacity) / 1000 : 0)
    case 'queue':
      return PRICES.queue + PRICES.queuePerConsumer * node.config.consumers
  }
}
