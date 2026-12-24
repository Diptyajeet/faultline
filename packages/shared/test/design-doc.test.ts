import * as fc from 'fast-check'
import { DEFAULT_CONFIG, makeEdge, makeNode } from '@faultline/engine'
import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { DesignDoc, designSchema, newId, shopDesign } from '../src'

function pair(): [DesignDoc, DesignDoc, () => void] {
  const [a, b] = [new DesignDoc(), new DesignDoc()]
  const sync = (): void => {
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc, Y.encodeStateVector(b.doc)))
    Y.applyUpdate(a.doc, Y.encodeStateAsUpdate(b.doc, Y.encodeStateVector(a.doc)))
  }
  a.fill(shopDesign, 'Shop')
  sync()
  return [a, b, sync]
}
const play = { playing: true, speed: 1, simTime: 0, serverTime: 0 }
const config = (doc: DesignDoc, id: string) => doc.read().nodes.find((node) => node.id === id)?.config as unknown as Record<string, unknown>

describe('shared document', () => {
  it('returns the design that was put in', () => {
    const [a, b] = pair()
    const sorted = [...shopDesign.nodes].sort((x, y) => (x.id < y.id ? -1 : 1))
    expect(a.read().nodes).toEqual(sorted)
    expect(b.read()).toEqual(a.read())
    expect(b.title).toBe('Shop')
  })

  it('keeps both changes when two people edit different settings of one component', () => {
    const [a, b, sync] = pair()
    a.setConfig('orders', 'replicas', 2)
    b.setConfig('orders', 'connectionLimit', 99)
    sync()
    expect(config(a, 'orders')).toMatchObject({ replicas: 2, connectionLimit: 99 })
    expect(b.read()).toEqual(a.read())
  })

  it('drops a new connection to a component that somebody else deleted', () => {
    const [a, b, sync] = pair()
    a.remove(['shop-a'])
    b.addNode({ ...makeNode('extra', 'service'), x: 0, y: 0 })
    b.addEdge(makeEdge('shop-a', 'extra'))
    b.setConfig('shop-a', 'instances', 9)
    sync()
    expect(a.read()).toEqual(b.read())
    expect(a.read().nodes.map((node) => node.id)).not.toContain('shop-a')
    expect(designSchema.safeParse(a.read()).success).toBe(true)
  })

  it('leaves out the same connection everywhere when two edits together make a circle', () => {
    const [a, b, sync] = pair()
    a.remove(['balancer-shop-a', 'balancer-shop-b'])
    sync()
    a.addEdge(makeEdge('shop-a', 'shop-b'))
    b.addEdge(makeEdge('shop-b', 'shop-a'))
    sync()
    expect(a.read()).toEqual(b.read())
    expect(a.read().edges.filter((edge) => edge.from.startsWith('shop') && edge.to.startsWith('shop'))).toHaveLength(1)
  })

  it('undoes only my own changes', () => {
    const [a, b, sync] = pair()
    a.setConfig('orders', 'replicas', 2)
    b.setConfig('shop-a', 'instances', 7)
    sync()
    a.undoManager.undo()
    sync()
    expect(config(b, 'orders').replicas).toBe(0)
    expect(config(b, 'shop-a').instances).toBe(7)
    expect(a.undoManager.canUndo()).toBe(false)
  })

  it('ends with one run when two people press Play together, and ignores faults of the lost one', () => {
    const [a, b, sync] = pair()
    a.startRun('run-a', 1, play)
    b.startRun('run-b', 2, play)
    b.addFault({ id: 'f', atSimTime: 5, type: 'killComponent', target: 'orders', params: {} })
    sync()
    expect(a.readRun()).toEqual(b.readRun())
    const winner = a.readRun()!
    expect(winner.faults).toHaveLength(winner.runId === 'run-b' ? 1 : 0)
  })

  it('opens documents with missing and invalid values', () => {
    const doc = new DesignDoc()
    const item = new Y.Map<unknown>([['kind', 'service'], ['name', ''], ['x', 'left'], ['c:instances', 1e9], ['c:unknown', 1]])
    doc.nodes.set('old', item)
    doc.nodes.set('strange', new Y.Map<unknown>([['kind', 'mainframe']]))
    expect(doc.read().nodes).toEqual([{ id: 'old', kind: 'service', name: 'Unnamed', x: 0, y: 0, config: DEFAULT_CONFIG.service }])
  })

  it('converges to one valid design whatever the edits and their order', () => {
    const id = fc.constantFrom('users', 'balancer', 'shop-a', 'shop-b', 'orders', 'n1', 'n2')
    const edit = fc.oneof(
      fc.record({ do: fc.constant('add' as const), id, x: fc.nat({ max: 100 }) }),
      fc.record({ do: fc.constant('remove' as const), id }),
      fc.record({ do: fc.constant('connect' as const), id, to: id }),
      fc.record({ do: fc.constant('set' as const), id, value: fc.integer({ min: -5, max: 60 }) }),
      fc.record({ do: fc.constant('undo' as const) }),
      fc.record({ do: fc.constant('sync' as const) }),
    )
    fc.assert(fc.property(fc.array(fc.tuple(fc.nat({ max: 1 }), edit), { maxLength: 40 }), (edits) => {
      const [a, b, sync] = pair()
      for (const [who, change] of edits) {
        const doc = who === 0 ? a : b
        if (change.do === 'add') doc.addNode({ ...makeNode(change.id, 'service'), x: change.x, y: 0 })
        if (change.do === 'remove') doc.remove([change.id])
        if (change.do === 'connect') doc.addEdge(makeEdge(change.id, change.to))
        if (change.do === 'set') doc.setConfig(change.id, 'instances', change.value)
        if (change.do === 'undo') doc.undoManager.undo()
        if (change.do === 'sync') sync()
      }
      sync()
      expect(a.read()).toEqual(b.read())
      expect(designSchema.safeParse(a.read()).error).toBeUndefined()
      // A fresh copy without any cache agrees too.
      const fresh = new DesignDoc()
      Y.applyUpdate(fresh.doc, Y.encodeStateAsUpdate(a.doc))
      expect(fresh.read()).toEqual(a.read())
    }), { numRuns: 150 })
  })

  it('makes ids that are long and different', () => {
    expect(newId()).toMatch(/^[\w-]{21}$/)
    expect(new Set(Array.from({ length: 1000 }, () => newId())).size).toBe(1000)
  })
})
