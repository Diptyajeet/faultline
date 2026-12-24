import type { DesignEdge, DesignNode, DesignSnapshot } from '@faultline/engine'

export type Problem = {
  /** Component or connection to point at, if there is one. */
  target?: string
  message: string
  /** Errors stop a run from starting. Warnings do not. */
  level: 'error' | 'warning'
}

/** Explains in plain words what is missing or strange in a design. */
export function checkDesign({ nodes, edges }: DesignSnapshot): Problem[] {
  const problems: Problem[] = []
  const error = (message: string, target?: string): void => void problems.push({ level: 'error', message, target })
  const warn = (message: string, target?: string): void => void problems.push({ level: 'warning', message, target })
  const incoming = (node: DesignNode): DesignEdge[] => edges.filter((edge) => edge.to === node.id)
  const outgoing = (node: DesignNode): DesignEdge[] => edges.filter((edge) => edge.from === node.id)

  if (!nodes.some((node) => node.kind === 'source')) error('Add a traffic component. Without one, nothing happens.')

  for (const node of nodes) {
    const goesNowhere = outgoing(node).length === 0
    if (node.kind === 'source') {
      if (goesNowhere) error(`${node.name} is not connected to anything.`, node.id)
      continue
    }
    if (incoming(node).length === 0) warn(`${node.name} has no incoming traffic.`, node.id)
    if (node.kind === 'loadBalancer' && goesNowhere) error(`${node.name} has no target to send requests to.`, node.id)
    if (node.kind === 'cache' && goesNowhere) error(`${node.name} has nothing behind it, so every miss would fail.`, node.id)
    if (node.kind === 'cache' && outgoing(node).length > 1) warn(`${node.name} uses only its first connection.`, node.id)
    if (node.kind === 'queue' && goesNowhere) warn(`Nothing takes messages from ${node.name}, so it only fills up.`, node.id)
  }

  const cycle = findCycle({ nodes, edges })
  if (cycle) {
    const names = cycle.map((id) => nodes.find((node) => node.id === id)!.name)
    error(`These call each other in a circle: ${names.join(' → ')}. Remove one connection.`, cycle[0])
  }
  return problems
}

/** Returns the components of a circle of connections, with the first repeated at the end, or null. */
export function findCycle({ nodes, edges }: DesignSnapshot): string[] | null {
  const targets = new Map(nodes.map((node) => [node.id, edges.filter((edge) => edge.from === node.id).map((edge) => edge.to)]))
  const finished = new Set<string>()
  const path: string[] = []
  const visit = (id: string): string[] | null => {
    const start = path.indexOf(id)
    if (start >= 0) return [...path.slice(start), id]
    if (finished.has(id)) return null
    path.push(id)
    for (const target of targets.get(id) ?? []) {
      const found = visit(target)
      if (found) return found
    }
    path.pop()
    finished.add(id)
    return null
  }
  for (const node of nodes) {
    const found = visit(node.id)
    if (found) return found
  }
  return null
}

/** Why a new connection is not allowed, or null if it is fine. */
export function whyNotConnect(design: DesignSnapshot, from: string, to: string): string | null {
  const source = design.nodes.find((node) => node.id === from)
  const target = design.nodes.find((node) => node.id === to)
  if (!source || !target) return 'That component no longer exists.'
  if (from === to) return 'A component cannot call itself.'
  if (target.kind === 'source') return 'Traffic only sends requests. It cannot receive them.'
  if (source.kind === 'database' || source.kind === 'externalApi') return `${source.name} answers requests but does not make any.`
  if (design.edges.some((edge) => edge.from === from && edge.to === to)) return 'These are already connected.'
  const withNew = { nodes: design.nodes, edges: [...design.edges, { ...design.edges[0], id: 'new', from, to }] }
  if (findCycle(withNew)) return 'That would make a circle of calls that never ends.'
  return null
}
