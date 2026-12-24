'use client'
import type { SimEvent } from '@faultline/engine'
import { FRAME_MICROS, MICROS_PER_SECOND, NodeStatus, SystemColumn } from '@faultline/engine'
import { describeEvent, makeNamer } from '@faultline/shared'
import type { KeyboardEvent, PointerEvent } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { formatTime } from '@/lib/format'
import type { Recording } from '@/sim/recording'
import { RUN_LIMIT } from '@/sim/simulator'
import { seek } from './actions'
import { useMoment, useRun, useSession } from './session'

/** The strip shows at least a minute and grows with the run, in steps that keep it calm. */
export function timelineLength(simTime: number): number {
  let seconds = 60
  while (seconds * MICROS_PER_SECOND < simTime * 1.05 && seconds * MICROS_PER_SECOND < RUN_LIMIT) seconds *= 1.5
  return Math.min(RUN_LIMIT, seconds * MICROS_PER_SECOND)
}

type Marker = { time: number; kind: 'fault' | 'error' | 'recovery'; text: string }

function findMarkers(events: readonly SimEvent[], nameOf: (id: string) => string): Marker[] {
  const markers: Marker[] = []
  for (const event of events) {
    const text = describeEvent(event, nameOf)?.text
    if (!text) continue
    if (event.type === 'fault') markers.push({ time: event.time, kind: event.faultType === 'heal' ? 'recovery' : 'fault', text })
    else if (event.type === 'firstError') markers.push({ time: event.time, kind: 'error', text })
    else if (event.type === 'status' && event.value === NodeStatus.Healthy && event.previous === NodeStatus.Recovering) {
      markers.push({ time: event.time, kind: 'recovery', text })
    }
  }
  return markers
}

/** Large enough to hit with a finger. */
const MARKER_PIXELS = 24

/** Markers that would cover each other become one. It keeps the shape and the time of the first, which is usually the cause. */
function groupMarkers(markers: readonly Marker[], pixelsPerMicro: number): Marker[][] {
  const groups: Marker[][] = []
  for (const marker of [...markers].sort((a, b) => a.time - b.time)) {
    const group = groups.at(-1)
    if (group && (marker.time - group[0].time) * pixelsPerMicro < MARKER_PIXELS) group.push(marker)
    else groups.push([marker])
  }
  return groups
}

/**
 * A seismograph of the run. The pen swings with slow answers and jumps with
 * failed ones, so trouble can be found at a glance and jumped to.
 */
export function Timeline() {
  const session = useSession()
  const { recording, simulator } = useMoment()
  const run = useRun()
  const strip = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const length = timelineLength(Math.max(simulator.simTime, run?.playback.simTime ?? 0))
  const events = recording?.events
  const markers = useMemo(() => (run && events ? findMarkers(events, makeNamer(run.design)) : []), [events, run])
  /** Remembered, because asking the browser for it makes it lay out the whole page. */
  const [size, setSize] = useState({ width: 0, height: 0 })
  const groups = useMemo(() => groupMarkers(markers, (size.width || 1000) / length), [markers, size.width, length])

  useEffect(() => {
    const element = canvas.current
    if (!element) return
    const watcher = new ResizeObserver(([{ contentRect }]) => setSize({ width: contentRect.width, height: contentRect.height }))
    watcher.observe(element)
    return () => watcher.disconnect()
  }, [])
  // Draws after every step of the simulation, and whenever the theme changes.
  useEffect(() => {
    const element = canvas.current
    if (!element || size.width === 0) return
    const draw = (): void => drawTrace(element, size, simulator.recording, simulator.simTime, length)
    draw()
    const watcher = new MutationObserver(draw)
    watcher.observe(document.documentElement, { attributeFilter: ['data-theme'] })
    return () => watcher.disconnect()
  })

  const timeAt = (event: PointerEvent): number => {
    const box = strip.current!.getBoundingClientRect()
    return Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * length
  }
  const onKeyDown = (event: KeyboardEvent): void => {
    const steps: Record<string, number> = { ArrowLeft: -0.5, ArrowRight: 0.5, PageDown: -5, PageUp: 5 }
    if (event.key === 'Home') seek(session, 0)
    else if (steps[event.key]) seek(session, simulator.simTime + steps[event.key] * MICROS_PER_SECOND)
    else return
    event.preventDefault()
    event.stopPropagation()
  }
  const canScrub = session.canRun && run !== null
  return (
    <div className="relative h-14 min-w-0 flex-1 select-none">
      <div
        ref={strip} role="slider" tabIndex={canScrub ? 0 : -1} aria-label="Moment in the run" aria-disabled={!canScrub}
        aria-valuemin={0} aria-valuemax={Math.round(length / MICROS_PER_SECOND)} aria-valuenow={Math.round(simulator.simTime / MICROS_PER_SECOND)}
        aria-valuetext={formatTime(simulator.simTime)}
        className={`absolute inset-0 touch-none rounded-sm ${canScrub ? 'cursor-ew-resize' : ''}`}
        onKeyDown={onKeyDown}
        onPointerDown={(event) => {
          if (!canScrub || event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          seek(session, timeAt(event))
        }}
        onPointerMove={(event) => {
          if (canScrub && event.currentTarget.hasPointerCapture(event.pointerId)) seek(session, timeAt(event))
        }}
      >
        <canvas ref={canvas} className="size-full" />
        {run && (
          <div className="pointer-events-none absolute inset-y-0 left-0 w-full" style={{ transform: `translateX(${(simulator.simTime / length) * 100}%)` }}>
            <div className="absolute top-0 bottom-3 -left-px w-0.5 bg-ink" />
            <div className="absolute bottom-1.5 -left-[5px] size-2.5 rotate-45 rounded-[1px] bg-ink" />
          </div>
        )}
      </div>
      {groups.map((group) => {
        const [{ time, kind }] = group
        const text = group.map((marker) => marker.text).join(' ')
        return (
          <button
            key={time} type="button" title={`${formatTime(time)}  ${text}`} aria-label={`Go to ${formatTime(time)}. ${text}`}
            disabled={!canScrub} onClick={() => seek(session, time)}
            className="absolute -top-2.5 z-[1] flex size-6 -translate-x-1/2 items-center justify-center"
            style={{ left: `${(time / length) * 100}%` }}
          >
            <MarkerShape kind={kind} />
          </button>
        )
      })}
    </div>
  )
}

export function MarkerShape({ kind }: { kind: Marker['kind'] }) {
  const color = { fault: 'var(--ink)', error: 'var(--failing)', recovery: 'var(--healthy)' }[kind]
  const path = { fault: 'M5 1 9 9H1z', error: 'M2 2l6 6M8 2 2 8', recovery: 'M5 1.5a3.5 3.5 0 1 0 .01 0z' }[kind]
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden fill={kind === 'error' ? 'none' : color} stroke={kind === 'error' ? color : 'var(--surface)'} strokeWidth={kind === 'error' ? 2.2 : 1}>
      <path d={path} />
    </svg>
  )
}

function drawTrace(canvas: HTMLCanvasElement, { width, height }: { width: number; height: number }, recording: Recording | null, simTime: number, length: number): void {
  const ratio = window.devicePixelRatio
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
  }
  const pen = canvas.getContext('2d')!
  pen.setTransform(ratio, 0, 0, ratio, 0, 0)
  pen.clearRect(0, 0, width, height)
  const style = getComputedStyle(canvas)
  const color = (name: string): string => style.getPropertyValue(name).trim()
  const middle = height / 2 - 1

  // Time ticks
  pen.font = `10px ${style.fontFamily}`
  pen.fillStyle = color('--ink-faint')
  pen.strokeStyle = color('--line')
  const seconds = length / MICROS_PER_SECOND
  const step = [5, 10, 30, 60, 120, 300].find((candidate) => (candidate / seconds) * width >= 56) ?? 600
  for (let at = 0; at < seconds; at += step) {
    const x = Math.round((at / seconds) * width) + 0.5
    pen.beginPath()
    pen.moveTo(x, 0)
    pen.lineTo(x, height - 12)
    pen.stroke()
    pen.fillText(formatTime(at * MICROS_PER_SECOND, false), x + 3, height - 2)
  }
  pen.beginPath()
  pen.moveTo(0, middle)
  pen.lineTo(width, middle)
  pen.stroke()
  if (!recording || recording.frameCount === 0) return

  const usual = usualLatency(recording)
  const frameWidth = (FRAME_MICROS / length) * width
  const colors = { calm: color('--ink-soft'), bad: color('--failing'), future: color('--line-strong') }
  const last = Math.min(recording.frameCount, Math.ceil(length / FRAME_MICROS))
  const stepFrames = Math.max(1, Math.floor(1 / frameWidth))
  for (let frame = 0; frame < last; frame += stepFrames) {
    let done = 0
    let failed = 0
    for (let i = frame; i < frame + stepFrames; i++) {
      done += recording.system(i, SystemColumn.Completed)
      failed += recording.system(i, SystemColumn.Failed)
    }
    const share = failed + done > 0 ? failed / (failed + done) : 0
    const slow = Math.min(1, Math.max(0, recording.system(frame, SystemColumn.P95Ms) / usual - 1) / 12)
    const swing = Math.min(1, 0.07 + slow * 0.5 + Math.sqrt(share) * 0.8) * (middle - 9)
    // The same frame always gets the same wobble, so the trace does not shimmer.
    const wobble = 0.55 + 0.45 * (((frame * 2654435761) >>> 0) / 4294967296)
    pen.fillStyle = frame * FRAME_MICROS > simTime ? colors.future : share > 0.01 ? colors.bad : colors.calm
    pen.fillRect(frame * frameWidth, middle - swing * wobble, Math.max(1, frameWidth * stepFrames - 0.4), swing * wobble * 2)
  }
}

/** Latency at the start of the run, as the measure of what is normal. */
function usualLatency(recording: Recording): number {
  const values: number[] = []
  for (let i = 10; i < Math.min(40, recording.frameCount); i++) values.push(recording.system(i, SystemColumn.P95Ms))
  values.sort((a, b) => a - b)
  return Math.max(5, values[Math.floor(values.length / 2)] ?? 5)
}
