import type { DesignEdge, DesignNode, DesignSnapshot, FaultEvent, FaultType } from '@faultline/engine'
import type { Design } from './schema'
import { designSchema } from './schema'
import { makeNamer } from './explain'
import type { Field } from './fields'
import { EDGE_FIELDS, NODE_FIELDS } from './fields'

/** One setting of one component or connection. The only kind of change a reviewer may suggest. */
export type Change = { target: string; setting: string; value: number | string | boolean }

export type Finding = {
  rule: 'singlePoint' | 'noBackoff' | 'noTimeout' | 'noLimit'
  /** Component or connection */
  target: string
  title: string
  detail: string
  /** The fault that shows the problem. */
  proof: { type: FaultType; target: string; params: FaultEvent['params'] }
  fix: { text: string; changes: Change[] }
}

/** The answer of the optional language model. */
export type AiReview = { explanation: string; suggestions: { reason: string; changes: Change[] }[] }

/** When the fault of a proof happens. Before that, everybody sees the system healthy. */
export const PROOF_SECOND = 3

/** Looks for well-known weak points. It only looks at parts that get traffic. */
export function reviewDesign(design: DesignSnapshot): Finding[] {
  const nameOf = makeNamer(design)
  const nodes = new Map(design.nodes.map((node) => [node.id, node]))
  const inUse = reachable(design)
  const findings: Finding[] = []
  for (const node of design.nodes) {
    if (!inUse.has(node.id)) continue
    findings.push(...singlePoint(node, design), ...noLimit(node, design))
  }
  for (const edge of design.edges) {
    if (!inUse.has(edge.from)) continue
    findings.push(...noBackoff(edge, nameOf(edge.id)), ...noTimeout(edge, nameOf(edge.id), nodes.get(edge.to)!))
  }
  return findings
}

/** Everything that requests can get to. */
function reachable({ nodes, edges }: DesignSnapshot): Set<string> {
  const found = new Set(nodes.filter((node) => node.kind === 'source').map((node) => node.id))
  // A set can grow while it is being walked through.
  for (const id of found) for (const edge of edges) if (edge.from === id) found.add(edge.to)
  return found
}

function singlePoint(node: DesignNode, design: DesignSnapshot): Finding[] {
  const isAlone = node.kind === 'service' ? node.config.instances === 1 : node.kind === 'database' && node.config.replicas === 0
  if (!isAlone || everyCallerHasOthers(node, design)) return []
  const isDatabase = node.kind === 'database'
  return [{
    rule: 'singlePoint', target: node.id,
    title: `${node.name} has only one server`,
    detail: `If it dies, nothing takes over, and every request that needs ${node.name} fails.`,
    proof: { type: 'killInstance', target: node.id, params: {} },
    fix: isDatabase
      ? { text: 'Add a replica that can take over', changes: [{ target: node.id, setting: 'replicas', value: 1 }] }
      : { text: 'Run two instances', changes: [{ target: node.id, setting: 'instances', value: 2 }] },
  }]
}

/** A balancer with health checks sends requests elsewhere, and a queue keeps them for later. */
function everyCallerHasOthers(node: DesignNode, { nodes, edges }: DesignSnapshot): boolean {
  return edges.filter((edge) => edge.to === node.id).every((edge) => {
    const caller = nodes.find((each) => each.id === edge.from)!
    if (caller.kind === 'queue') return true
    return caller.kind === 'loadBalancer' && caller.config.healthChecks && edges.filter((other) => other.from === caller.id).length > 1
  })
}

function noLimit(node: DesignNode, design: DesignSnapshot): Finding[] {
  const setting = node.kind === 'queue' ? 'capacity' : 'queueLimit'
  const limit = node.kind === 'queue' ? node.config.capacity : node.kind === 'service' || node.kind === 'database' ? node.config.queueLimit : null
  if (limit !== 0) return []
  const source = design.nodes.find((each) => each.kind === 'source' && reachable({ nodes: [each], edges: design.edges }).has(node.id))
  if (!source) return []
  return [{
    rule: 'noLimit', target: node.id,
    title: `The waiting line of ${node.name} has no limit`,
    detail: 'When more arrives than it can handle, the line only grows. Everyone waits longer and longer, and it needs a long time to recover.',
    proof: { type: 'trafficSpike', target: source.id, params: { multiplier: 10, durationMs: 10_000 } },
    fix: { text: 'Refuse new work when the line is long', changes: [{ target: node.id, setting, value: node.kind === 'queue' ? 10_000 : 200 }] },
  }]
}

function noBackoff({ id, config }: DesignEdge, name: string): Finding[] {
  if (config.retries === 0 || config.backoffMs > 0) return []
  return [{
    rule: 'noBackoff', target: id,
    title: `${name} retries at once`,
    detail: `When the target has trouble, every failed request comes back up to ${config.retries} more ${config.retries === 1 ? 'time' : 'times'} immediately. That keeps an overloaded system down.`,
    // Longer than the timeout, so that calls fail and are repeated.
    proof: { type: 'addLatency', target: id, params: { extraMs: Math.min(60_000, Math.max(500, config.timeoutMs * 1.5)), durationMs: 5000 } },
    fix: { text: 'Wait before each retry', changes: [{ target: id, setting: 'backoffMs', value: 200 }] },
  }]
}

function noTimeout({ id, config }: DesignEdge, name: string, target: DesignNode): Finding[] {
  if (config.timeoutMs > 0) return []
  return [{
    rule: 'noTimeout', target: id,
    title: `${name} waits for ever`,
    detail: `Without a timeout, a lost answer from ${target.name} is never noticed. The caller keeps waiting, and its slots fill up.`,
    proof: { type: 'cutConnection', target: id, params: { durationMs: 10_000 } },
    fix: { text: 'Give up after one second', changes: [{ target: id, setting: 'timeoutMs', value: 1000 }] },
  }]
}

/** A change in words, for example "Orders: Replicas 0 → 1". */
export function describeChange(design: DesignSnapshot, { target, setting, value }: Change): string {
  const node = design.nodes.find((each) => each.id === target)
  const item = node ?? design.edges.find((each) => each.id === target)
  const field = (node ? NODE_FIELDS[node.kind] : EDGE_FIELDS)[setting as never] as Field | undefined
  if (!item || !field) return 'This part does not exist any more.'
  const show = (each: unknown): string => {
    if (field.type === 'switch') return each ? 'on' : 'off'
    if (field.type === 'choice') return field.options[String(each)] ?? String(each)
    if (each === 0 && field.zero) return field.zero
    return field.percent ? `${Number(each) * 100}%` : `${String(each)}${field.unit ? ` ${field.unit}` : ''}`
  }
  return `${makeNamer(design)(target)}: ${field.label} ${show(item.config[setting as never])} → ${show(value)}`
}

/**
 * Applies suggested changes to a copy. Returns null if any of them does not fit:
 * an unknown target or setting, or a value outside its limits. Suggestions may
 * come from a language model, so nothing about them is trusted.
 */
export function applyChanges(design: Design, changes: readonly Change[]): Design | null {
  const copy = { nodes: design.nodes.map((node) => ({ ...node, config: { ...node.config } })), edges: design.edges.map((edge) => ({ ...edge, config: { ...edge.config } })) }
  for (const { target, setting, value } of changes) {
    const item = [...copy.nodes, ...copy.edges].find((each) => each.id === target)
    if (!item || !Object.hasOwn(item.config, setting)) return null
    const config = item.config as unknown as Record<string, unknown>
    config[setting] = value
  }
  const checked = designSchema.safeParse(copy)
  return checked.success ? checked.data : null
}
