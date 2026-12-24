import type { FaultEvent } from '@faultline/engine'
import { DEFAULT_CONFIG, DEFAULT_EDGE, secondsToMicros } from '@faultline/engine'
import type { Design, PlacedNode } from '@faultline/shared'
import { checkDesign } from '@faultline/shared'
import type { Challenge } from './types'

/** The faults of a challenge, aimed at the components of this design. */
export function faultsFor(challenge: Challenge, design: Design): FaultEvent[] {
  return challenge.faults.flatMap(({ second, type, hits, params }, i) =>
    design.nodes.filter(hits).map((node) => ({ id: `script-${i}-${node.id}`.slice(0, 64), atSimTime: secondsToMicros(second), type, target: node.id, params: params ?? {} })))
}

/**
 * What a design does that this challenge does not allow. Empty means it is fair.
 * Players may change everything about their system, but not the outside world:
 * the traffic, how long work takes, and how fast machines and networks are.
 */
export function brokenRules(challenge: Challenge, design: Design): string[] {
  const problems = checkDesign(design).filter((problem) => problem.level === 'error').map((problem) => problem.message)
  const sources = design.nodes.filter((node) => node.kind === 'source')
  const given = challenge.start.nodes.filter((node) => node.kind === 'source')
  const isSame = sources.length === given.length && given.every((source) =>
    sources.some((other) => other.id === source.id && sameSettings(other.config, source.config)))
  if (!isSame) problems.push('The traffic cannot be changed in a challenge.')

  for (const node of design.nodes) problems.push(...tooGood(node))
  // A queue says "done" before any work happens. Where people wait for an answer, that would be cheating.
  if (challenge.goals.leftInQueues === undefined && design.nodes.some((node) => node.kind === 'queue')) problems.push('People wait for an answer here, so a queue cannot be used.')
  if (design.edges.some((edge) => edge.config.latencyMs < DEFAULT_EDGE.latencyMs)) problems.push(`A connection needs at least ${DEFAULT_EDGE.latencyMs} ms.`)
  if (problems.length === 0) problems.push(...missingWork(challenge, design))
  return [...new Set(problems)]
}

const sameSettings = (a: object, b: object): boolean =>
  JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort())

function tooGood({ name, kind, config }: PlacedNode): string[] {
  const problems: string[] = []
  const atLeast = (value: number, least: number, what: string, unit: string): void => {
    if (value < least) problems.push(`${name}: ${what} cannot be shorter than ${least} ${unit}.`)
  }
  if (kind === 'database') {
    atLeast(config.failoverSeconds, DEFAULT_CONFIG.database.failoverSeconds, 'failover', 's')
    atLeast(config.replicationLagMs, DEFAULT_CONFIG.database.replicationLagMs, 'replication lag', 'ms')
  }
  if (kind === 'service' && config.autoscale) {
    atLeast(config.startupSeconds, DEFAULT_CONFIG.service.startupSeconds, 'start-up', 's')
    atLeast(config.cooldownSeconds, DEFAULT_CONFIG.service.cooldownSeconds, 'the cooldown', 's')
  }
  if (kind === 'cache') {
    atLeast(config.responseTimeMs, DEFAULT_CONFIG.cache.responseTimeMs, 'the response time', 'ms')
    if (config.mode === 'hitRate' && config.hitRate > DEFAULT_CONFIG.cache.hitRate) problems.push(`${name}: a fixed hit rate can be at most ${DEFAULT_CONFIG.cache.hitRate * 100}%.`)
    if (config.mode === 'hitRate' && config.expirySeconds < DEFAULT_CONFIG.cache.expirySeconds) problems.push(`${name}: with a fixed hit rate, entries expire after at least ${DEFAULT_CONFIG.cache.expirySeconds} s.`)
  }
  return problems
}

/**
 * Follows every way a request can take and looks for work that is left out. A
 * load balancer picks one target, so all of them must do the work. Everything
 * else calls all its targets, so it is enough if one of them does.
 */
function missingWork(challenge: Challenge, design: Design): string[] {
  const nodes = new Map(design.nodes.map((node) => [node.id, node]))
  /** Remembered, because ways share parts. */
  const known = new Map<string, Set<number>>()
  const doneFrom = (id: string): Set<number> => {
    const before = known.get(id)
    if (before) return before
    const node = nodes.get(id)!
    const next = design.edges.filter((edge) => edge.from === id).map((edge) => doneFrom(edge.to))
    const all = [...challenge.required.keys()]
    const done = new Set(all.filter((i) => challenge.required[i].isMetBy(node) ||
      (node.kind === 'loadBalancer' ? next.length > 0 && next.every((each) => each.has(i)) : next.some((each) => each.has(i)))))
    known.set(id, done)
    return done
  }
  const sources = design.nodes.filter((node) => node.kind === 'source').map((source) => doneFrom(source.id))
  return challenge.required.filter((_, i) => !sources.every((done) => done.has(i)))
    .map(({ text }) => `Every request still needs ${text}.`)
}
