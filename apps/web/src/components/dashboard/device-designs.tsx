'use client'
import { DesignDoc } from '@faultline/shared'
import { useCallback, useEffect, useState } from 'react'
import { IndexeddbPersistence } from 'y-indexeddb'
import { createLocalDesign, forgetDesign, localDesigns } from '@/lib/local-designs'
import type { Card } from './designs'
import { DesignGrid } from './designs'

/** Opens the stored document of a design for a moment. */
async function withStored<T>(id: string, action: (doc: DesignDoc) => T): Promise<T> {
  const doc = new DesignDoc()
  const storage = new IndexeddbPersistence(`design-${id}`, doc.doc)
  await storage.whenSynced
  const result = action(doc)
  await storage.destroy()
  doc.destroy()
  return result
}

const load = (): Promise<Card[]> => Promise.all(localDesigns().map(async ({ id, title, openedAt }) =>
  ({ id, title, changedAt: openedAt, design: await withStored(id, (doc) => doc.read()) })))

/** The dashboard of a guest: everything that was opened on this device. */
export default function DeviceDesigns() {
  const [cards, setCards] = useState<Card[] | null>(null)
  const refresh = useCallback(async (): Promise<boolean> => {
    setCards(await load())
    return true
  }, [])
  useEffect(() => void refresh().catch(() => setCards([])), [refresh])
  if (!cards) return <p role="status" className="text-soft">Loading your designs…</p>
  return <DesignGrid cards={cards} actions={{
    rename: async (id, title) => {
      await withStored(id, (doc) => doc.setTitle(title))
      const list = localDesigns().map((each) => (each.id === id ? { ...each, title } : each))
      localStorage.setItem('faultline-designs', JSON.stringify(list))
      return refresh()
    },
    duplicate: async (id) => {
      const { design, title } = await withStored(id, (doc) => ({ design: doc.read(), title: doc.title }))
      await createLocalDesign(design, `${title.slice(0, 53)} (copy)`)
      return refresh()
    },
    remove: async (id) => {
      // A guest may have shared it. Then it is also on the server.
      await fetch(`/api/designs/${id}`, { method: 'DELETE' }).catch(() => null)
      forgetDesign(id)
      return refresh()
    },
  }} />
}
