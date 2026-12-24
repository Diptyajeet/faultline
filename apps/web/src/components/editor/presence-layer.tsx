'use client'
import { useOnViewportChange, useReactFlow, ViewportPortal } from '@xyflow/react'
import { MousePointer2 } from 'lucide-react'
import { useCallback, useEffect, useRef } from 'react'
import { useStore } from '@/lib/store'
import type { OpenedDesign } from '@/room/opened-design'
import { readPresence } from '@/room/presence'
import { useUi } from './session'

/** Cursors of the others, and "follow this person". Lives inside the canvas. */
export function PresenceLayer({ room, following, onStopFollowing }: { room: OpenedDesign; following: number | null; onStopFollowing: () => void }) {
  const flow = useReactFlow()
  const people = useStore(room.state, (state) => state.people)
  const selected = useUi((ui) => ui.selected)
  const elements = useRef(new Map<number, HTMLDivElement>())
  const frame = useRef<HTMLDivElement>(null)

  useEffect(() => room.setPresence('selected', selected), [room, selected])

  /** The middle of what I see, so that it means the same on another screen size. */
  const reportView = useCallback(() => {
    const box = frame.current?.closest('.react-flow')?.getBoundingClientRect()
    if (!box) return
    const middle = flow.screenToFlowPosition({ x: box.left + box.width / 2, y: box.top + box.height / 2 })
    room.setPresence('view', { x: Math.round(middle.x), y: Math.round(middle.y), zoom: Math.round(flow.getZoom() * 100) / 100 })
  }, [flow, room])
  useOnViewportChange({ onChange: reportView, onEnd: reportView })
  useEffect(reportView, [reportView, people.length])

  useEffect(() => {
    const move = (): void => {
      for (const [clientId, element] of elements.current) {
        const cursor = readPresence(room.awareness, clientId)?.cursor
        element.style.visibility = cursor ? 'visible' : 'hidden'
        if (cursor) element.style.transform = `translate(${cursor.x}px, ${cursor.y}px)`
      }
      const view = following === null ? null : readPresence(room.awareness, following)?.view
      if (view) void flow.setCenter(view.x, view.y, { zoom: view.zoom, duration: 100 })
    }
    move()
    room.awareness.on('change', move)
    return () => room.awareness.off('change', move)
  }, [flow, following, people, room])

  // Taking the canvas in hand ends following.
  useEffect(() => {
    const canvas = frame.current?.closest('.react-flow')
    if (following === null || !canvas) return
    // In the capture phase, because React Flow keeps these events to itself.
    canvas.addEventListener('pointerdown', onStopFollowing, { capture: true })
    canvas.addEventListener('wheel', onStopFollowing, { capture: true, passive: true })
    return () => {
      canvas.removeEventListener('pointerdown', onStopFollowing, { capture: true })
      canvas.removeEventListener('wheel', onStopFollowing, { capture: true })
    }
  }, [following, onStopFollowing])

  return (
    <>
      <div ref={frame} hidden />
      <ViewportPortal>
        {people.map((person) => (
          <div
            key={person.clientId} data-testid="cursor" aria-hidden className="pointer-events-none absolute top-0 left-0 z-10 transition-transform duration-75 ease-linear"
            ref={(element) => {
              if (element) elements.current.set(person.clientId, element)
              return () => void elements.current.delete(person.clientId)
            }}
          >
            <MousePointer2 size={17} fill={person.color} stroke="var(--ground)" />
            <span className="absolute top-4 left-3 rounded-sm px-1.5 py-px text-[11px] font-medium whitespace-nowrap text-[#141210]" style={{ background: person.color }}>{person.name}</span>
          </div>
        ))}
      </ViewportPortal>
    </>
  )
}
