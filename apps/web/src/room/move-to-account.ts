import { DesignDoc } from '@faultline/shared'
import { IndexeddbPersistence } from 'y-indexeddb'
import { Awareness } from 'y-protocols/awareness'
import { forgetDesign, forgetEntry } from '@/lib/local-designs'
import type { Pass } from './connection'
import { RoomConnection } from './connection'

/** The same work must not be moved twice when the page renders twice. */
let running: Promise<number> | null = null

/** Moves designs from this device into the account of whoever is signed in. Gives back how many failed. */
export const moveToAccount = (ids: string[]): Promise<number> => (running ??= moveAll(ids).finally(() => (running = null)))

async function moveAll(ids: string[]): Promise<number> {
  let failed = 0
  for (const id of ids) {
    try {
      await moveOne(id)
    } catch {
      failed++
    }
  }
  return failed
}

async function moveOne(id: string): Promise<void> {
  const design = new DesignDoc()
  const storage = new IndexeddbPersistence(`design-${id}`, design.doc)
  try {
    await storage.whenSynced
    // Opened once and never used: not worth keeping.
    if (design.nodes.size === 0) return forgetDesign(id)
    const body = JSON.stringify({ title: design.title, design: design.read() })
    const response = await fetch(`/api/designs/${id}`, { method: 'PUT', body })
    if (!response.ok) throw new Error(`Not moved: ${response.status}`)
    await sendToRoom(id, design)
    forgetEntry(id)
  } finally {
    await storage.destroy()
    design.destroy()
  }
}

/**
 * Gives the room this device's document itself. Otherwise another device would
 * start the room from the copy on the web server, and later two histories of
 * the same design would have to be merged.
 */
async function sendToRoom(id: string, design: DesignDoc): Promise<void> {
  const awareness = new Awareness(design.doc)
  awareness.setLocalState(null)
  const { promise, resolve } = Promise.withResolvers<void>()
  const connection = new RoomConnection(design.doc, awareness, {
    getPass: async () => {
      const response = await fetch(`/api/designs/${id}/access`, { method: 'POST', body: JSON.stringify({ guest: 'moving-guest' }) })
      if (!response.ok) throw new Error(String(response.status))
      return await response.json() as Pass
    },
    onPass: (pass) => pass.room ?? resolve(),
    onState: () => {}, onGone: resolve, onClock: () => {},
    // The room asks for our document right after connecting, so by now it was sent.
    onSynced: resolve,
  })
  // Without the room the design is still in the account, so do not wait for ever.
  const timer = setTimeout(resolve, 8000)
  await promise
  clearTimeout(timer)
  connection.destroy()
  awareness.destroy()
}
