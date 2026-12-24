'use client'
import type { Replay } from '@faultline/shared'
import { DesignDoc } from '@faultline/shared'
import { Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { createLocalDesign } from '@/lib/local-designs'
import { localReplays } from '@/lib/local-replays'
import { Simulator } from '@/sim/simulator'
import { Editor } from './editor'
import { EditorLoading } from './editor-loading'
import type { Session } from './session'
import { createUi } from './session'

/** Shows a saved run. It opens at the moment where it was saved, so the whole story is there at once. */
export function OpenReplay({ id, shared }: { id: string; shared?: Replay }) {
  const [session, setSession] = useState<Session | 'missing' | null>(null)
  useEffect(() => {
    const replay = shared ?? localReplays().find((each) => each.id === id)
    if (!replay) return setSession('missing')
    const doc = new DesignDoc()
    const simulator = new Simulator()
    doc.loadRun({ ...replay.run, playback: { ...replay.run.playback, playing: false } }, replay.title)
    simulator.follow(doc.readRun())
    doc.onRunChange(() => simulator.follow(doc.readRun()))
    setSession({ doc, simulator, ui: createUi(), canEdit: false, canRun: true, canBreak: false })
    return () => {
      simulator.destroy()
      doc.destroy()
    }
  }, [id, shared])

  if (session === null) return <EditorLoading />
  if (session === 'missing') return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center gap-4 px-5">
      <h1 className="text-[30px] leading-tight">There is no replay here</h1>
      <p className="text-soft">It was deleted, or it was saved on another device.</p>
      <a href="/" className="button">Go to the start page</a>
    </main>
  )
  const copy = async (): Promise<void> => {
    location.href = `/design/${await createLocalDesign(session.doc.read(), session.doc.title)}`
  }
  return <Editor session={session} toolbar={<button type="button" className="button" onClick={() => void copy()}><Copy size={14} aria-hidden />Copy this design</button>}
    notice={<p className="border-b border-line bg-raised px-3 py-1.5 text-[12.5px] text-soft">This is a replay. Play it or drag the timeline. Nothing here changes the original.</p>} />
}
