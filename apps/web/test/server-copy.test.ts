import { DesignDoc, shopDesign } from '@faultline/shared'
import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { startFromCopy, writeCopy } from '@/room/server-copy'
import type { ServerCopy } from '@/room/server-copy'

const merge = (a: DesignDoc, b: DesignDoc): void => {
  Y.applyUpdate(a.doc, Y.encodeStateAsUpdate(b.doc))
  Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc))
}
const start = (copy: ServerCopy): DesignDoc => {
  const doc = new DesignDoc()
  startFromCopy(doc, copy)
  return doc
}
const owner = new DesignDoc()
owner.fill(shopDesign, 'Shop')
const saved = JSON.parse(writeCopy(owner)) as ServerCopy

test.each([
  ['the owner and a visitor', (): [DesignDoc, DesignDoc] => [owner, start(saved)]],
  ['two visitors of a copy without a document', (): [DesignDoc, DesignDoc] => [start({ ...saved, document: null }), start({ ...saved, document: null })]],
  ['two visitors of a copy with a damaged document', (): [DesignDoc, DesignDoc] => [start({ ...saved, document: 'AAEC' }), start({ ...saved, document: 'AAEC' })]],
])('%s can both change a design before they meet', (_, open) => {
  const [a, b] = open()
  expect(b.read()).toEqual(a.read())
  a.remove(['shop-a'])
  b.remove(['shop-b'])
  b.setConfig('orders', 'replicas', 2)
  merge(a, b)
  expect(a.read()).toEqual(b.read())
  expect(a.read().nodes.map((node) => node.id)).toEqual(['balancer', 'orders', 'users'])
  expect(a.read().nodes[1].config).toMatchObject({ replicas: 2 })
})

test('a title from the dashboard is newer than the one in the document', () => {
  expect(start({ ...saved, title: 'Renamed' }).title).toBe('Renamed')
  const doc = new DesignDoc()
  doc.meta.set('title', 'From the room')
  startFromCopy(doc, saved)
  expect([doc.meta.has('schemaVersion'), doc.read().nodes.length]).toEqual([true, 5])
})

test('a document with contents is left alone', () => {
  const doc = start(saved)
  doc.remove(['users'])
  startFromCopy(doc, saved)
  expect(doc.read().nodes).toHaveLength(4)
})
