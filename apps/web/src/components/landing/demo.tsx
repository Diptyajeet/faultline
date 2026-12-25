'use client'
import { NodeColumn, NodeStatus, secondsToMicros } from '@faultline/engine'
import type { FaultEvent } from '@faultline/engine'
import { DesignDoc, explainRun, shopDesign } from '@faultline/shared'
import { ReactFlowProvider } from '@xyflow/react'
import { Pause, Play } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { injectFault, restart, togglePlay } from '@/components/editor/actions'
import { Canvas } from '@/components/editor/canvas'
import { Announcer } from '@/components/editor/feedback'
import type { Session } from '@/components/editor/session'
import { createUi, SessionContext, useMoment, useRun, useSession } from '@/components/editor/session'
import { Timeline } from '@/components/editor/timeline'
import { formatTime } from '@/lib/format'
import { Simulator } from '@/sim/simulator'

const DEATH = secondsToMicros(5)
const deathOfTheDatabase = (id: string): FaultEvent => ({ id, atSimTime: DEATH, type: 'killInstance', target: 'orders', params: {} })

/** The first thing a visitor sees: the real engine, about to lose its database. */
export default function Demo() {
  const [session, setSession] = useState<Session | null>(null)
  useEffect(() => {
    const doc = new DesignDoc()
    const simulator = new Simulator()
    doc.fill(shopDesign, 'Online shop')
    doc.onRunChange(() => simulator.follow(doc.readRun()))
    const next: Session = { doc, simulator, ui: createUi(), canEdit: false, canRun: true, canBreak: true }
    restart(next, 7, [deathOfTheDatabase('first')])
    setSession(next)
    return () => {
      simulator.destroy()
      doc.destroy()
    }
  }, [])
  if (!session) return null
  return <SessionContext value={session}><ReactFlowProvider><Stage /></ReactFlowProvider></SessionContext>
}

function Stage() {
  const session = useSession()
  const { simulator } = useMoment()
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1"><Canvas embedded /></div>
      <Narrator />
      <div className="flex items-center gap-3 border-t border-line bg-surface px-3 py-2.5">
        <button type="button" className="icon-button border border-line" aria-label={simulator.playing ? 'Pause' : 'Play'} onClick={() => togglePlay(session)}>{simulator.playing ? <Pause size={15} /> : <Play size={15} />}</button>
        <span className="tabular w-12 font-semibold">{formatTime(simulator.simTime)}</span>
        <Timeline />
      </div>
      <Announcer />
    </div>
  )
}

function Narrator() {
  const session = useSession()
  const run = useRun()
  const { recording, frame, simulator } = useMoment()
  const [hasReplica, setHasReplica] = useState(false)
  const dead = recording !== null && recording.node(frame, 'orders', NodeColumn.Status) === NodeStatus.Down
  const shoppers = recording?.node(frame, 'users', NodeColumn.Status) ?? NodeStatus.Healthy
  const events = recording?.events
  const headline = useMemo(() => (run && events ? explainRun(events.filter((event) => event.time <= simulator.simTime), run.design).headline : ''), [events, run, simulator.simTime])
  const isOver = simulator.simTime > DEATH

  const addReplica = (): void => {
    setHasReplica(true)
    session.doc.setConfig('orders', 'replicas', 1)
    restart(session, 7, [deathOfTheDatabase('second')])
  }
  let text = 'Shoppers are buying. Everything depends on one database.'
  if (hasReplica && !isOver) text = 'The same traffic and the same failure, but now the database has a replica.'
  else if (hasReplica && !dead && shoppers === NodeStatus.Healthy) text = 'The shop recovered by itself. Drag the trace below to watch it again.'
  else if (hasReplica && !dead && shoppers === NodeStatus.Recovering) text = 'The replica is now the primary, and orders flow again.'
  else if (hasReplica) text = 'The primary died again. This time a replica is taking over.'
  else if (isOver) text = headline
  return (
    <div className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 border-t border-line bg-raised px-4 py-2.5">
      <p className="min-w-52 flex-1 text-[14px]" data-testid="narrator">{text}</p>
      <div className="flex flex-wrap gap-2">
        {isOver && !hasReplica && dead && <button type="button" className="button" onClick={() => injectFault(session, 'heal', 'orders')}>Restart the database</button>}
        {isOver && !hasReplica && <button type="button" className="button button-strong" onClick={addReplica}>Add a replica, try again</button>}
        {hasReplica && <a href="/new?template=shop" className="button button-strong">Break it yourself</a>}
      </div>
    </div>
  )
}
