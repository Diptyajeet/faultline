'use client'
import { BreakerState, EdgeColumn, NodeColumn, NodeStatus } from '@faultline/engine'
import type { Edge, EdgeProps } from '@xyflow/react'
import { EdgeLabelRenderer, Position } from '@xyflow/react'
import { memo, useEffect, useState } from 'react'
import { useReducedMotion } from 'motion/react'
import { curveBetween, curvePath, NODE_HEIGHT, NODE_WIDTH, pointOn } from './geometry'
import { useMoment } from './session'

export type WireEdgeType = Edge<Record<string, never>, 'wire'>

export const WireEdge = memo(function WireEdge({ id, source, target, sourceX, sourceY, targetX, targetY, sourcePosition }: EdgeProps<WireEdgeType>) {
  const { recording, frame, simulator } = useMoment()
  const reducedMotion = useReducedMotion()
  const vertical = sourcePosition === Position.Bottom
  const curve = vertical
    ? curveBetween({ x: sourceX - NODE_WIDTH / 2, y: sourceY - NODE_HEIGHT }, { x: targetX - NODE_WIDTH / 2, y: targetY }, true)
    : curveBetween({ x: sourceX - NODE_WIDTH, y: sourceY - NODE_HEIGHT / 2 }, { x: targetX, y: targetY - NODE_HEIGHT / 2 })
  const path = curvePath(curve)
  const isLive = recording !== null && frame >= 0 && recording.has(id)
  const total = (column: number): number => (isLive ? recording.sum((i) => recording.edge(i, id, column), frame, 10) : 0)
  const sent = total(EdgeColumn.Sent)
  const failed = total(EdgeColumn.Failed)
  const finished = failed + total(EdgeColumn.Succeeded)
  const failing = finished > 0 && failed / finished >= 0.2
  const breaker = isLive ? recording.edge(frame, id, EdgeColumn.Breaker) : BreakerState.Closed
  const targetStatus = isLive ? recording.node(frame, target, NodeColumn.Status) : NodeStatus.Healthy
  const targetBroken = targetStatus === NodeStatus.Down || targetStatus === NodeStatus.Failing

  // When the target breaks, a ripple runs back towards the caller.
  const [ripples, setRipples] = useState(0)
  useEffect(() => {
    if (targetBroken && simulator.playing) setRipples((count) => count + 1)
  }, [targetBroken, simulator])

  const cut = activeCut(simulator.record?.faults, id, simulator.simTime)
  const label = cut ? 'Cut' : breaker === BreakerState.Open ? 'Breaker open' : breaker === BreakerState.HalfOpen ? 'Breaker testing' : null
  const middle = pointOn(curve, 0.5)
  return (
    <>
      <path d={path} fill="none" stroke="transparent" strokeWidth={22} className="react-flow__edge-interaction" />
      <path
        d={path} fill="none" className="wire" strokeLinecap="round"
        stroke={failing || cut ? 'var(--failing)' : 'var(--line-strong)'}
        strokeWidth={1.5 + Math.min(2, Math.log10(1 + sent) * 0.7)}
        strokeDasharray={cut || breaker === BreakerState.Open ? '3 7' : reducedMotion && sent > 0 ? `${Math.max(2, 14 - 4 * Math.log10(1 + sent))} 6` : undefined}
      />
      {ripples > 0 && <path key={ripples} d={path} pathLength={1} fill="none" stroke="var(--failing)" strokeWidth={5} strokeLinecap="round" className="ripple" />}
      {label && (
        <EdgeLabelRenderer>
          <div
            className="pointer-events-none absolute rounded-sm border border-line-strong bg-surface px-1.5 py-px text-[11px] font-medium text-ink"
            style={{ transform: `translate(-50%, -50%) translate(${middle.x}px, ${middle.y}px)` }}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
      <title>{`${source} to ${target}`}</title>
    </>
  )
})

type Faults = readonly { type: string; target: string; atSimTime: number; params: { durationMs?: number } }[]

/** Whether the connection is cut at a moment, according to the list of faults. */
function activeCut(faults: Faults | undefined, id: string, simTime: number): boolean {
  let cut = false
  for (const fault of faults ?? []) {
    if (fault.target !== id || fault.atSimTime > simTime) continue
    if (fault.type === 'heal') cut = false
    if (fault.type === 'cutConnection') cut = fault.params.durationMs === undefined || fault.atSimTime + fault.params.durationMs * 1000 > simTime
  }
  return cut
}
