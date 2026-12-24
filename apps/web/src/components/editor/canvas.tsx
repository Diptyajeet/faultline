'use client'
import type { NodeKind } from '@faultline/engine'
import type { PlacedNode } from '@faultline/shared'
import { NODE_KINDS, whyNotConnect } from '@faultline/shared'
import type { Connection, EdgeChangeset, NodeChangeset } from '@xyflow/react'
import { Background, BackgroundVariant, ReactFlow, SelectionMode, useReactFlow } from '@xyflow/react'
import type { DragEvent, ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { addComponent, connect } from './actions'
import type { ComponentNodeType } from './component-node'
import { ComponentNode } from './component-node'
import { NODE_HEIGHT, NODE_WIDTH, turned } from './geometry'
import { useDesign, useMoment, useSession, useUi } from './session'
import { TrafficLayer } from './traffic-layer'
import type { WireEdgeType } from './wire-edge'
import { WireEdge } from './wire-edge'

export const KIND_MIME = 'application/x-faultline-kind'
const nodeTypes = { component: ComponentNode }
const edgeTypes = { wire: WireEdge }
export type Watchers = ReadonlyMap<string, readonly { name: string; color: string }[]>
const NOBODY: Watchers = new Map()
const NO_NAMES: readonly { name: string; color: string }[] = []
/** Positions reach other people at most this often while dragging. */
const DRAG_INTERVAL_MS = 66

type Props = {
  watchers?: Watchers
  onPointer?: (point: { x: number; y: number } | null) => void
  children?: ReactNode
  /** On the landing page, the wheel scrolls the page and not the canvas. */
  embedded?: boolean
}

export function Canvas({ watchers = NOBODY, onPointer, children, embedded = false }: Props) {
  const session = useSession()
  const { doc, ui, canEdit, simulator } = session
  const design = useDesign()
  const selected = useUi((state) => state.selected)
  const flow = useReactFlow<ComponentNodeType, WireEdgeType>()
  const [nodes, setNodes] = useState<ComponentNodeType[]>([])
  const vertical = useNarrow() && !canEdit
  const dragging = useRef(new Set<string>())
  const lastWrite = useRef(0)

  // The document is the truth. Only a component that I am dragging right now is ahead of it.
  useEffect(() => {
    setNodes((before) => {
      const old = new Map(before.map((node) => [node.id, node]))
      return design.nodes.map((component) => toFlowNode(component, old.get(component.id), selected.includes(component.id), watchers.get(component.id) ?? NO_NAMES, dragging.current.has(component.id), vertical))
    })
  }, [design, selected, watchers, vertical])

  const edges = useMemo<WireEdgeType[]>(() => {
    const names = new Map(design.nodes.map((node) => [node.id, node.name]))
    return design.edges.map((edge) => ({
      id: edge.id, type: 'wire', source: edge.from, target: edge.to, selected: selected.includes(edge.id), data: {},
      ariaLabel: `Connection from ${names.get(edge.from)} to ${names.get(edge.to)}`,
    }))
  }, [design, selected])

  const select = useCallback((changes: Iterable<{ type: string }>) => {
    const next = new Set(ui.get().selected)
    let changed = false
    for (const change of changes as Iterable<{ type: string; id: string; selected?: boolean }>) {
      if (change.type !== 'select' || next.has(change.id) === change.selected) continue
      if (change.selected) next.add(change.id)
      else next.delete(change.id)
      changed = true
    }
    if (changed) ui.set({ selected: [...next] })
  }, [ui])

  const onNodesChange = useCallback((changes: NodeChangeset<ComponentNodeType>) => {
    setNodes((current) => changes.applyTo(current))
    select(changes)
    const moves: { id: string; x: number; y: number }[] = []
    let finished = false
    for (const change of changes) {
      if (change.type !== 'position' || !change.position) continue
      moves.push({ id: change.id, x: Math.round(change.position.x), y: Math.round(change.position.y) })
      if (change.dragging) dragging.current.add(change.id)
      else {
        dragging.current.delete(change.id)
        finished = true
      }
    }
    if (moves.length === 0 || !canEdit) return
    const now = performance.now()
    if (finished || now - lastWrite.current >= DRAG_INTERVAL_MS) {
      lastWrite.current = now
      doc.moveNodes(moves)
    }
    simulator.wake()
  }, [canEdit, doc, select, simulator])

  const onEdgesChange = useCallback((changes: EdgeChangeset<WireEdgeType>) => select(changes), [select])

  const isValidConnection = useCallback((connection: Connection | WireEdgeType) =>
    connection.source !== null && connection.target !== null && whyNotConnect(doc.read(), connection.source, connection.target) === null, [doc])

  const onDrop = (event: DragEvent): void => {
    const kind = event.dataTransfer.getData(KIND_MIME) as NodeKind
    if (!NODE_KINDS.includes(kind)) return
    event.preventDefault()
    const point = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
    addComponent(session, kind, { x: point.x - NODE_WIDTH / 2, y: point.y - NODE_HEIGHT / 2 })
  }

  return (
    <CanvasFrame>
      <ReactFlow
        key={String(vertical)}
        nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
        onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
        onConnect={(connection) => connect(session, connection.source, connection.target)}
        isValidConnection={isValidConnection}
        onMove={() => simulator.wake()}
        onPointerMove={onPointer && ((event) => onPointer(flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })))}
        onPointerLeave={onPointer && (() => onPointer(null))}
        onDragOver={(event) => {
          if (!canEdit || !event.dataTransfer.types.includes(KIND_MIME)) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
        }}
        onDrop={canEdit ? onDrop : undefined}
        nodesDraggable={canEdit} nodesConnectable={canEdit} edgesReconnectable={false}
        // Deleting goes through the document, so that it can be undone.
        deleteKeyCode={null} selectionKeyCode="Shift" multiSelectionKeyCode={['Shift', 'Meta', 'Control']} selectionMode={SelectionMode.Partial}
        connectionRadius={36} minZoom={0.2} maxZoom={2} fitView fitViewOptions={{ padding: '12%', maxZoom: 1.15 }}
        zoomOnScroll={!embedded} panOnDrag={!embedded || undefined} preventScrolling={!embedded} zoomOnDoubleClick={false}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="var(--line)" />
        <TrafficLayer vertical={vertical} />
        {children}
      </ReactFlow>
    </CanvasFrame>
  )
}

/** Only while playing may colours fade. While scrubbing, everything follows the pointer at once. */
function CanvasFrame({ children }: { children: ReactNode }) {
  const { simulator } = useMoment()
  return <div className="canvas relative size-full" data-playing={simulator.playing}>{children}</div>
}

const narrowQuery = '(max-width: 640px)'
function useNarrow(): boolean {
  return useSyncExternalStore((listener) => {
    const query = window.matchMedia(narrowQuery)
    query.addEventListener('change', listener)
    return () => query.removeEventListener('change', listener)
  }, () => window.matchMedia(narrowQuery).matches, () => false)
}

function toFlowNode(component: PlacedNode, old: ComponentNodeType | undefined, selected: boolean, watchers: readonly { name: string; color: string }[], isDragged: boolean, vertical: boolean): ComponentNodeType {
  const position = isDragged && old ? old.position : vertical ? turned(component) : { x: component.x, y: component.y }
  if (old && old.data.component === component && old.selected === selected && old.data.watchers === watchers && old.data.vertical === vertical && old.position.x === position.x && old.position.y === position.y) return old
  return {
    ...old, id: component.id, type: 'component', position, selected,
    width: NODE_WIDTH, height: NODE_HEIGHT, data: { component, watchers, vertical }, ariaLabel: component.name,
  }
}
