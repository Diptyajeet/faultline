'use client'
import { canWrite } from '@faultline/shared'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useStore } from '@/lib/store'
import type { Known } from '@/room/opened-design'
import { OpenedDesign } from '@/room/opened-design'
import type { Watchers } from './canvas'
import { Editor } from './editor'
import { LiveNotice, People, SavedState } from './people'
import { PresenceLayer } from './presence-layer'
import type { Session } from './session'
import { createUi } from './session'
import { ShareButton, ShareDialog } from './share'
import { useWide } from './use-wide'

export function OpenDesign({ id, template, known }: { id: string; template?: string; known: Known }) {
  const [room, setRoom] = useState<OpenedDesign | null>(null)
  useEffect(() => {
    const opened = new OpenedDesign(id, known, template)
    setRoom(opened)
    return () => opened.close()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- what the server knew matters only at the start
  }, [id])
  return room ? <Opened room={room} accounts={known.accounts} /> : <EditorLoading />
}

function Opened({ room, accounts }: { room: OpenedDesign; accounts: boolean }) {
  const wide = useWide()
  const phase = useStore(room.state, (state) => state.phase)
  const live = useStore(room.state, (state) => state.live)
  const role = useStore(room.state, (state) => state.role)
  const people = useStore(room.state, (state) => state.people)
  const [following, setFollowing] = useState<number | null>(null)
  const [ui] = useState(createUi)
  const stopFollowing = useCallback(() => setFollowing(null), [])

  const mayWrite = canWrite(role)
  const session = useMemo<Session>(() => ({ doc: room.doc, simulator: room.simulator, ui, canEdit: wide && mayWrite, canRun: mayWrite, canBreak: mayWrite }), [room, ui, wide, mayWrite])
  const watchers = useMemo<Watchers>(() => {
    const map = new Map<string, { name: string; color: string }[]>()
    for (const { name, color, selected } of people) for (const id of selected) map.set(id, [...map.get(id) ?? [], { name, color }])
    return map
  }, [people])
  const onPointer = useCallback((point: { x: number; y: number } | null) =>
    room.setPresence('cursor', point && { x: Math.round(point.x), y: Math.round(point.y) }), [room])

  if (phase === 'missing') return <Missing />
  if (phase === 'opening') return <EditorLoading />
  if (phase === 'waiting') return <EditorLoading text={live === 'offline' || live === 'unavailable' ? 'This design is not on this device yet, and its room cannot be reached. Trying again…' : undefined} />
  // Someone I follow may have left.
  const followed = people.some((person) => person.clientId === following) ? following : null
  return (
    <Editor
      session={session} watchers={watchers} onPointer={onPointer}
      toolbar={<><SavedState room={room} /><People room={room} following={followed} onFollow={setFollowing} />{accounts && <ShareButton />}</>}
      notice={<><LiveNotice room={room} />{!wide && mayWrite && <SmallScreenNotice />}</>}
      overlay={<PresenceLayer room={room} following={followed} onStopFollowing={stopFollowing} />}
    >
      {accounts && <ShareDialog room={room} />}
    </Editor>
  )
}

/** The same page for designs that do not exist and for private ones, so that nobody can tell them apart. */
const Missing = () => (
  <main className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center gap-4 px-5">
    <h1 className="text-[30px] leading-tight">There is no design here</h1>
    <p className="text-soft">It was deleted, or it is private. If somebody sent you this link, ask them to share the design with you.</p>
    <div className="flex gap-2"><a href="/" className="button">Go to the start page</a><a href="/new" className="button button-strong">Make a new design</a></div>
  </main>
)

export const SmallScreenNotice = () => (
  <p className="border-b border-line bg-raised px-3 py-1.5 text-[12.5px] text-soft">You can watch, break and rewind here. To change the design, please use a tablet or a computer.</p>
)

export function EditorLoading({ text = 'Opening the design…' }: { text?: string }) {
  return (
    <div className="flex h-dvh flex-col" role="status">
      <div className="h-12 border-b border-line bg-surface" />
      <div className="flex flex-1 items-center justify-center px-5 text-center text-soft">{text}</div>
      <div className="h-28 border-t border-line bg-surface" />
    </div>
  )
}
