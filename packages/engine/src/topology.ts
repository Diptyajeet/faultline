import type { DesignEdge, DesignNode, DesignSnapshot, FrameLayout } from './types'
import { EDGE_COLUMNS, NODE_COLUMNS, SYSTEM_COLUMNS } from './types'

/** The design with ids replaced by array positions, which are faster to follow. */
export type Topology = {
  nodes: readonly DesignNode[]
  edges: readonly DesignEdge[]
  /** Outgoing connections of each component. */
  outgoing: readonly (readonly number[])[]
  edgeFrom: Int32Array
  edgeTo: Int32Array
  nodeIndex: ReadonlyMap<string, number>
  edgeIndex: ReadonlyMap<string, number>
  layout: FrameLayout
}

/**
 * Sorting by id means two browsers whose shared document lists the same
 * components in a different order still get identical runs.
 */
export function buildTopology(design: DesignSnapshot): Topology {
  const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  const nodes = [...design.nodes].sort(byId)
  const nodeIndex = new Map(nodes.map((node, index) => [node.id, index]))
  const edges = design.edges.filter((edge) => nodeIndex.has(edge.from) && nodeIndex.has(edge.to)).sort(byId)
  const edgeIndex = new Map(edges.map((edge, index) => [edge.id, index]))
  const outgoing: number[][] = nodes.map(() => [])
  const edgeFrom = new Int32Array(edges.length)
  const edgeTo = new Int32Array(edges.length)
  edges.forEach((edge, index) => {
    edgeFrom[index] = nodeIndex.get(edge.from)!
    edgeTo[index] = nodeIndex.get(edge.to)!
    outgoing[edgeFrom[index]].push(index)
  })
  return {
    nodes,
    edges,
    outgoing,
    edgeFrom,
    edgeTo,
    nodeIndex,
    edgeIndex,
    layout: {
      nodeIds: nodes.map((node) => node.id),
      edgeIds: edges.map((edge) => edge.id),
      stride: SYSTEM_COLUMNS + nodes.length * NODE_COLUMNS + edges.length * EDGE_COLUMNS,
    },
  }
}
