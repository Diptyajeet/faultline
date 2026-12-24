'use client'
import { DesignDoc, TEMPLATES } from '@faultline/shared'
import { useEffect, useState } from 'react'
import { IndexeddbPersistence } from 'y-indexeddb'
import { rememberDesign } from '@/lib/local-designs'
import { Simulator } from '@/sim/simulator'
import { Editor } from './editor'
import type { Session } from './session'
import { createUi } from './session'
import { useWide } from './use-wide'

/** Opens a design from this device's storage and keeps it saved there. */
export function OpenDesign({ id, template }: { id: string; template?: string }) {
  const canEdit = useWide()
  const [parts, setParts] = useState<Pick<Session, 'doc' | 'simulator' | 'ui'> | null>(null)

  useEffect(() => {
    const doc = new DesignDoc()
    const simulator = new Simulator()
    const storage = new IndexeddbPersistence(`design-${id}`, doc.doc)
    let open = true
    const start = (): void => {
      if (!open) return
      const chosen = TEMPLATES.find((each) => each.id === template)
      if (chosen) doc.fill(chosen.design, chosen.name)
      simulator.follow(doc.readRun())
      doc.onRunChange(() => simulator.follow(doc.readRun()))
      doc.onDesignChange(() => rememberDesign(id, doc.title))
      rememberDesign(id, doc.title)
      setParts({ doc, simulator, ui: createUi() })
    }
    // Private windows may refuse storage. The design then lives until the page closes.
    storage.whenSynced.then(start, start)
    return () => {
      open = false
      simulator.destroy()
      void storage.destroy()
      doc.destroy()
    }
  }, [id, template])

  if (!parts) return <EditorLoading />
  return <Editor session={{ ...parts, canEdit, canRun: true, canBreak: true }} notice={!canEdit && <SmallScreenNotice />} />
}

export const SmallScreenNotice = () => (
  <p className="border-b border-line bg-raised px-3 py-1.5 text-[12.5px] text-soft">You can watch, break and rewind here. To change the design, please use a tablet or a computer.</p>
)

export function EditorLoading() {
  return (
    <div className="flex h-dvh flex-col" role="status" aria-label="Opening the design">
      <div className="h-12 border-b border-line bg-surface" />
      <div className="flex flex-1 items-center justify-center text-soft">Opening the design…</div>
      <div className="h-28 border-t border-line bg-surface" />
    </div>
  )
}
