'use client'
import { NodeColumn, NodeStatus } from '@faultline/engine'
import type { PlacedNode } from '@faultline/shared'
import { KIND_INFO } from '@faultline/shared'
import type { Node, NodeProps } from '@xyflow/react'
import { Handle, Position } from '@xyflow/react'
import { memo, useEffect, useRef } from 'react'
import { KindGlyph, STATUS_COLORS, STATUS_NAMES, StatusShape } from '@/components/ui/glyphs'
import { formatCount, formatPercent } from '@/lib/format'
import type { Recording } from '@/sim/recording'
import { NODE_HEIGHT, NODE_WIDTH } from './geometry'
import { useMoment, useSession } from './session'

export type ComponentNodeType = Node<{ component: PlacedNode; watchers: readonly { name: string; color: string }[]; vertical: boolean }, 'component'>

/** One short line about the component's settings, shown before a run. */
function settingsLine(node: PlacedNode): string {
  switch (node.kind) {
    case 'source': return `${formatCount(node.config.requestsPerSecond)} requests/s`
    case 'loadBalancer': return { roundRobin: 'Round robin', leastConnections: 'Least connections', random: 'Random' }[node.config.strategy]
    case 'service': return `${node.config.instances}${node.config.autoscale ? `–${node.config.maxInstances}` : ''} x ${node.config.concurrency} slots`
    case 'database': return node.config.replicas === 0 ? 'One server' : `Primary + ${node.config.replicas} ${node.config.replicas === 1 ? 'replica' : 'replicas'}`
    case 'cache': return node.config.mode === 'hitRate' ? `${formatPercent(node.config.hitRate)} hits` : `${formatCount(node.config.capacity)} items`
    case 'queue': return `${node.config.consumers} consumers`
    case 'externalApi': return `${formatCount(node.config.latencyMs)} ms`
  }
}

/** The most useful live numbers for each kind, averaged over the last second. */
function liveLine(node: PlacedNode, recording: Recording, frame: number): string {
  const perSecond = (column: number): number => recording.sum((i) => recording.node(i, node.id, column), frame, 10)
  const now = (column: number): number => recording.node(frame, node.id, column)
  const rate = `${formatCount(perSecond(NodeColumn.Arrivals))}/s`
  const waiting = now(NodeColumn.QueueDepth)
  const line = waiting > 0 ? ` · ${formatCount(waiting)} waiting` : ''
  switch (node.kind) {
    case 'service': return `${rate} · ${now(NodeColumn.Alive)} up${line}`
    case 'database': return `${rate} · ${now(NodeColumn.Alive)} up${line}`
    case 'cache': {
      const arrivals = perSecond(NodeColumn.Arrivals)
      return `${rate} · ${formatPercent(arrivals > 0 ? perSecond(NodeColumn.Special) / arrivals : 0)} hits`
    }
    case 'queue': return `${rate}${line || ' · empty'}`
    default: return rate
  }
}

/** How full the component is, 0 to 1. */
function loadOf(node: PlacedNode, recording: Recording, frame: number): number {
  if (node.kind === 'queue') {
    const limit = node.config.capacity || 10_000
    return Math.min(1, recording.node(frame, node.id, NodeColumn.QueueDepth) / limit)
  }
  return recording.sum((i) => recording.node(i, node.id, NodeColumn.Utilisation), frame, 5) / Math.min(5, frame + 1)
}

export const ComponentNode = memo(function ComponentNode({ data, selected }: NodeProps<ComponentNodeType>) {
  const { component, watchers, vertical } = data
  const { canEdit } = useSession()
  const { recording, frame, simulator } = useMoment()
  const isLive = recording !== null && frame >= 0 && recording.has(component.id)
  const status = isLive ? recording.node(frame, component.id, NodeColumn.Status) : NodeStatus.Healthy
  const load = isLive ? loadOf(component, recording, frame) : 0
  const broken = status === NodeStatus.Failing || status === NodeStatus.Down
  const module = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!broken || !simulator.playing) return
    const element = module.current
    element?.classList.add('impact')
    const timer = setTimeout(() => element?.classList.remove('impact'), 400)
    return () => clearTimeout(timer)
  }, [broken, simulator])

  const canReceive = component.kind !== 'source'
  const canSend = component.kind !== 'database' && component.kind !== 'externalApi'
  const label = isLive ? STATUS_NAMES[status] : 'Not running'
  return (
    <div
      ref={module}
      className="module relative flex overflow-hidden rounded-md border bg-surface shadow-panel"
      style={{
        width: NODE_WIDTH, height: NODE_HEIGHT,
        borderColor: watchers[0]?.color ?? (selected ? 'var(--ink)' : status === NodeStatus.Healthy ? 'var(--line)' : STATUS_COLORS[status]),
        background: status === NodeStatus.Down ? 'var(--failing-wash)' : undefined,
      }}
      data-status={isLive ? STATUS_NAMES[status].toLowerCase() : 'idle'}
      data-testid={`component-${component.id}`}
    >
      {/* The level rises with load, like liquid in a gauge. */}
      <div className="relative w-1.5 shrink-0 bg-line" title={`${formatPercent(load)} full`}>
        <div className="level absolute inset-0 origin-bottom" style={{ transform: `scaleY(${load})`, background: STATUS_COLORS[status] }} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 px-3">
        <div className="flex items-center gap-2">
          <span className="text-soft"><KindGlyph kind={component.kind} size={17} /></span>
          <span className="truncate font-medium">{component.name}</span>
        </div>
        <div className="tabular truncate text-[12px] text-soft">
          {isLive ? liveLine(component, recording, frame) : settingsLine(component)}
        </div>
        <div className="flex h-4 items-center gap-1.5 text-[11.5px] text-soft">
          {isLive ? <><StatusShape status={status} size={9} />{label}</> : <span className="text-faint">{KIND_INFO[component.kind].label}</span>}
        </div>
      </div>
      {watchers.length > 0 && (
        <div className="absolute top-1 right-1 max-w-24 truncate rounded-sm px-1 text-[10px] font-medium text-[#141210]" style={{ background: watchers[0].color }}>
          {watchers.map((watcher) => watcher.name).join(', ')}
        </div>
      )}
      {canReceive && <Handle type="target" position={vertical ? Position.Top : Position.Left} isConnectable={canEdit} />}
      {canSend && <Handle type="source" position={vertical ? Position.Bottom : Position.Right} isConnectable={canEdit} />}
    </div>
  )
})
