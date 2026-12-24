import type { ConfigByKind, EdgeConfig, NodeKind } from '@faultline/engine'
import { makeEdge, makeNode, Runner, secondsToMicros } from '@faultline/engine'
import { describe, expect, test } from 'vitest'
import type { Design, Finding } from '../src'
import { applyChanges, describeChange, designSchema, PROOF_SECOND, reviewDesign, shopDesign } from '../src'

const place = <K extends NodeKind>(id: string, kind: K, config: Partial<ConfigByKind[K]> = {}) => ({ ...makeNode(id, kind, config), x: 0, y: 0 })

/** A chain without weak points. Tests weaken one thing. */
function chain(weak: { api?: Partial<ConfigByKind['service']>; db?: Partial<ConfigByKind['database']>; edge?: Partial<EdgeConfig> } = {}): Design {
  return {
    nodes: [place('users', 'source', { requestsPerSecond: 200 }), place('api', 'service', { concurrency: 20, ...weak.api }), place('db', 'database', { replicas: 1, connectionLimit: 10, ...weak.db })],
    edges: [makeEdge('users', 'api', { timeoutMs: 3000 }), makeEdge('api', 'db', weak.edge)],
  }
}

const CASES: { rule: Finding['rule']; name: string; weak: Design; strong: Design }[] = [
  { rule: 'singlePoint', name: 'a database without replicas', weak: chain({ db: { replicas: 0 } }), strong: chain() },
  { rule: 'singlePoint', name: 'a service with one instance', weak: chain({ api: { instances: 1, concurrency: 40 } }), strong: chain() },
  { rule: 'noBackoff', name: 'retries without a pause', weak: chain({ edge: { retries: 4, backoffMs: 0, timeoutMs: 200 }, db: { queueLimit: 1000 } }), strong: chain({ edge: { retries: 4, backoffMs: 200 } }) },
  { rule: 'noTimeout', name: 'a connection without a timeout', weak: chain({ edge: { timeoutMs: 0 } }), strong: chain() },
  { rule: 'noLimit', name: 'a database with an endless line', weak: chain({ db: { queueLimit: 0, connectionLimit: 3 }, api: { concurrency: 500 } }), strong: chain({ db: { connectionLimit: 3 }, api: { concurrency: 500 } }) },
]

/** Failed and very slow requests, together with those still waiting. */
function harm(design: Design, proof: Finding['proof'] | null): number {
  const faults = proof ? [{ id: 'proof', atSimTime: secondsToMicros(PROOF_SECOND), ...proof }] : []
  const runner = new Runner(design, 7, faults)
  runner.runUntil(secondsToMicros(25))
  const { failed, inProgress, p99Ms } = runner.totals()
  return failed + inProgress + p99Ms
}

describe.each(CASES)('$rule: $name', ({ rule, weak, strong }) => {
  test('is found in the weak design and not in the strong one', () => {
    expect(designSchema.safeParse(weak).success).toBe(true)
    expect(reviewDesign(weak).map((finding) => finding.rule)).toEqual([rule])
    expect(reviewDesign(strong)).toEqual([])
  })

  test('its proof does harm', () => {
    const [{ proof }] = reviewDesign(weak)
    expect(harm(weak, proof)).toBeGreaterThan(harm(weak, null) * 3)
  })

  test('its fix removes the finding and helps against the same fault', () => {
    const [{ proof, fix }] = reviewDesign(weak)
    const fixed = applyChanges(weak, fix.changes)!
    expect(reviewDesign(fixed)).toEqual([])
    expect(harm(fixed, proof)).toBeLessThan(harm(weak, proof))
  })
})

test('a queue without a limit is found, and one with a limit is not', () => {
  const design = (capacity: number): Design => ({
    nodes: [place('users', 'source'), place('jobs', 'queue', { capacity }), place('worker', 'service', { instances: 1 })],
    edges: [makeEdge('users', 'jobs'), makeEdge('jobs', 'worker')],
  })
  // The single worker is fine: its work waits in the queue.
  expect(reviewDesign(design(0)).map(({ rule, target }) => [rule, target])).toEqual([['noLimit', 'jobs']])
  expect(reviewDesign(design(5000))).toEqual([])
})

test('servers behind a balancer replace each other, but only with health checks', () => {
  const design = (healthChecks: boolean): Design => ({
    nodes: [place('users', 'source'), place('lb', 'loadBalancer', { healthChecks }), place('a', 'service', { instances: 1 }), place('b', 'service', { instances: 1 })],
    edges: [makeEdge('users', 'lb'), makeEdge('lb', 'a'), makeEdge('lb', 'b')],
  })
  expect(reviewDesign(design(true))).toEqual([])
  expect(reviewDesign(design(false))).toHaveLength(2)
})

test('parts without traffic are not reviewed', () => {
  expect(reviewDesign({ nodes: [place('db', 'database')], edges: [] })).toEqual([])
})

test('the online shop has the weak point that the landing page shows', () => {
  expect(reviewDesign(shopDesign).map((finding) => finding.title)).toContain('Orders has only one server')
})

describe('suggested changes', () => {
  const design = chain()
  test('are applied to a copy', () => {
    expect(applyChanges(design, [{ target: 'db', setting: 'replicas', value: 2 }])?.nodes[2].config).toMatchObject({ replicas: 2 })
    expect(design.nodes[2].config).toMatchObject({ replicas: 1 })
  })

  test('are shown in words', () => {
    expect(describeChange(design, { target: 'db', setting: 'replicas', value: 2 })).toMatch(/^db: .+ 1 → 2$/)
    expect(describeChange(design, { target: design.edges[1].id, setting: 'timeoutMs', value: 0 })).toMatch(/^api → db: .+ 1000 ms → None$/)
    expect(describeChange(design, { target: 'gone', setting: 'replicas', value: 2 })).toBe('This part does not exist any more.')
  })

  test.each([
    ['an unknown target', { target: 'nothing', setting: 'replicas', value: 1 }],
    ['an unknown setting', { target: 'db', setting: 'price', value: 1 }],
    ['an inherited key', { target: 'db', setting: '__proto__', value: 1 }],
    ['a value outside the limits', { target: 'db', setting: 'replicas', value: 900 }],
    ['a value of another type', { target: 'db', setting: 'replicas', value: 'many' }],
  ])('are refused for %s', (_, change) => {
    expect(applyChanges(design, [change])).toBeNull()
  })
})
