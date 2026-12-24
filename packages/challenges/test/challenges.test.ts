import { makeEdge, makeNode } from '@faultline/engine'
import type { Design } from '@faultline/shared'
import { designSchema } from '@faultline/shared'
import { describe, expect, it } from 'vitest'
import { brokenRules, CHALLENGES, findChallenge, scoreDesign, SEEDS, TooHeavyError } from '../src'
import { change, SOLUTIONS } from './solutions'

describe.each(CHALLENGES.map((challenge) => [challenge.id, challenge] as const))('%s', (id, challenge) => {
  it('starts with a valid design that does not pass', async () => {
    expect(designSchema.safeParse(challenge.start).success).toBe(true)
    const score = await scoreDesign(challenge, challenge.start)
    expect(score.brokenRules).toEqual([])
    expect(score.passed).toBe(false)
    expect(score.points).toBeLessThan(60)
    expect(score.runs).toHaveLength(SEEDS.length)
    expect(score.runs).toContain(false)
  })

  it('can be solved within its budget, with the same result each time', async () => {
    const score = await scoreDesign(challenge, SOLUTIONS[id])
    expect(score.brokenRules).toEqual([])
    expect(score.goals.filter((goal) => !goal.met)).toEqual([])
    expect(score.points).toBeGreaterThanOrEqual(70)
    expect(await scoreDesign(challenge, SOLUTIONS[id])).toEqual(score)
  })
})

describe('rules', () => {
  const first = findChallenge('one-database')!
  const rules = (design: Design): string => brokenRules(first, design).join(' ')

  it('protects the outside world', () => {
    expect(rules(change('one-database', { nodes: { users: { requestsPerSecond: 1 } } }))).toContain('traffic cannot be changed')
    expect(rules(change('one-database', { nodes: { orders: { readTimeMs: 0 } } }))).toContain('still needs a database')
    expect(rules(change('one-database', { nodes: { shop: { serviceTimeMs: 0 } } }))).toContain('still needs the shop')
    expect(rules(change('one-database', { nodes: { orders: { replicas: 1, failoverSeconds: 0 } } }))).toContain('failover cannot be shorter')
    expect(rules(change('one-database', { edges: { 'users-shop': { latencyMs: 0 } } }))).toContain('at least 1 ms')
  })

  it('does not let the work be left out', () => {
    expect(rules(change('one-database', { disconnect: ['shop-orders'] }))).toContain('still needs a database')
    const queue = { ...makeNode('q', 'queue'), x: 0, y: 0 }
    expect(rules(change('one-database', { add: [queue], connect: [makeEdge('shop', 'q'), makeEdge('q', 'orders')], disconnect: ['shop-orders'] }))).toContain('queue cannot be used')
  })

  it('wants the work on every branch of a load balancer, but only once behind a service', () => {
    const balancer = { ...makeNode('lb', 'loadBalancer'), x: 0, y: 0 }
    const other = { ...makeNode('other', 'service', { serviceTimeMs: 15 }), x: 0, y: 0 }
    const split = { add: [balancer, other], connect: [makeEdge('users', 'lb'), makeEdge('lb', 'shop'), makeEdge('lb', 'other')], disconnect: ['users-shop'] }
    expect(rules(change('one-database', split))).toContain('still needs a database')
    expect(rules(change('one-database', { ...split, connect: [...split.connect, makeEdge('other', 'orders')] }))).toBe('')
    expect(rules(change('one-database', { add: [other], connect: [makeEdge('shop', 'other')] }))).toBe('')
  })

  it('stops designs that need too much computing time', async () => {
    await expect(scoreDesign(first, first.start, { events: 1000 })).rejects.toThrow(TooHeavyError)
  })
})
