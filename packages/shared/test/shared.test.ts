import type { FaultEvent } from '@faultline/engine'
import { DEFAULT_CONFIG, DEFAULT_EDGE, makeEdge, Runner, secondsToMicros } from '@faultline/engine'
import { describe, expect, it } from 'vitest'
import { checkDesign, designSchema, edgeConfigSchema, explainRun, NODE_KINDS, nodeConfigSchemas, shopDesign, TEMPLATES, whyNotConnect } from '../src'

describe('schema', () => {
  it.each(NODE_KINDS)('accepts the default settings of %s', (kind) => {
    expect(nodeConfigSchemas[kind].safeParse(DEFAULT_CONFIG[kind]).success).toBe(true)
  })
  it('accepts default connections and every template', () => {
    expect(edgeConfigSchema.safeParse(DEFAULT_EDGE).success).toBe(true)
    for (const template of TEMPLATES) expect(designSchema.safeParse(template.design).error).toBeUndefined()
  })
  it.each([
    ['a dangling connection', { ...shopDesign, edges: [...shopDesign.edges, makeEdge('orders', 'ghost')] }],
    ['two components with one id', { ...shopDesign, nodes: [...shopDesign.nodes, shopDesign.nodes[0]] }],
    ['an unknown setting', { edges: [], nodes: [{ ...shopDesign.nodes[1], config: { ...shopDesign.nodes[1].config, evil: 1 } }] }],
    ['a number that is too large', { edges: [], nodes: [{ ...shopDesign.nodes[0], config: { ...shopDesign.nodes[0].config, requestsPerSecond: 1e9 } }] }],
    ['an endless number', { edges: [], nodes: [{ ...shopDesign.nodes[0], x: Infinity }] }],
  ])('refuses %s', (_, design) => expect(designSchema.safeParse(design).success).toBe(false))
})

describe('design check', () => {
  it('is happy with the templates', () => {
    for (const { design } of TEMPLATES) expect(checkDesign(design)).toEqual([])
  })
  it('names what is wrong', () => {
    const lonely = { nodes: shopDesign.nodes, edges: shopDesign.edges.slice(1) }
    const messages = checkDesign(lonely).map((problem) => problem.message)
    expect(messages).toContain('Shoppers is not connected to anything.')
    expect(messages).toContain('Front door has no incoming traffic.')
  })
  it('finds circles', () => {
    const circle = { ...shopDesign, edges: [...shopDesign.edges, makeEdge('shop-a', 'balancer')] }
    expect(checkDesign(circle).some((problem) => problem.message.includes('in a circle: '))).toBe(true)
  })
  it('explains refused connections', () => {
    expect(whyNotConnect(shopDesign, 'shop-a', 'balancer')).toMatch(/circle/)
    expect(whyNotConnect(shopDesign, 'orders', 'shop-a')).toMatch(/does not make any/)
    expect(whyNotConnect(shopDesign, 'balancer', 'shop-a')).toMatch(/already/)
    expect(whyNotConnect(shopDesign, 'shop-a', 'shop-b')).toBeNull()
  })
})

describe('explanation', () => {
  const explain = (faults: FaultEvent[], seconds = 20) => {
    const runner = new Runner(shopDesign, 1, faults)
    return explainRun(runner.runUntil(secondsToMicros(seconds)).events, shopDesign)
  }
  it('says nothing happened when nothing did', () => expect(explain([]).headline).toBe('Nothing has gone wrong yet.'))
  it('names the trigger and where the failure spread', () => {
    const { headline, steps } = explain([{ id: 'x', atSimTime: secondsToMicros(5), type: 'killComponent', target: 'orders', params: {} }])
    expect(headline).toMatch(/^Orders was killed\. The failure spread to .*Shop A.* within \d/)
    expect(headline).toContain('Shoppers')
    expect(steps[0].text).toBe('Orders was killed.')
  })
  it('notices a system that survives', () => {
    expect(explain([{ id: 'x', atSimTime: secondsToMicros(5), type: 'addLatency', target: 'orders', params: { extraMs: 1 } }]).headline)
      .toBe('The system survived one fault.')
  })
})
