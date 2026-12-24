'use client'
import { FRAME_MICROS, FRAMES_PER_SECOND, NodeColumn, SystemColumn } from '@faultline/engine'
import { useEffect, useRef, useState } from 'react'
import { formatCount, formatMs, formatPercent, formatTime } from '@/lib/format'
import type { Recording } from '@/sim/recording'
import { useMoment } from './session'
import { timelineLength } from './timeline'

type Series = { name: string; color: string; dash?: number[]; read: (recording: Recording, frame: number) => number }
type Chart = { title: string; format: (value: number) => string; least: number; series: Series[] }

const perSecond = (column: number) => (recording: Recording, frame: number): number =>
  recording.sum((i) => recording.system(i, column), frame, FRAMES_PER_SECOND)

const CHARTS: Chart[] = [
  { title: 'Requests a second', format: formatCount, least: 10, series: [
    { name: 'Answered', color: '--ink-soft', read: perSecond(SystemColumn.Completed) },
    { name: 'Failed', color: '--failing', dash: [5, 3], read: perSecond(SystemColumn.Failed) },
  ] },
  { title: 'Latency', format: formatMs, least: 10, series: [
    { name: 'p50', color: '--line-strong', read: (r, f) => r.system(f, SystemColumn.P50Ms) },
    { name: 'p95', color: '--ink-faint', read: (r, f) => r.system(f, SystemColumn.P95Ms) },
    { name: 'p99', color: '--ink', read: (r, f) => r.system(f, SystemColumn.P99Ms) },
  ] },
  { title: 'Error rate', format: formatPercent, least: 0.05, series: [
    { name: 'Errors', color: '--failing', read: (r, f) => {
      const failed = perSecond(SystemColumn.Failed)(r, f)
      const all = failed + perSecond(SystemColumn.Completed)(r, f)
      return all > 0 ? failed / all : 0
    } },
  ] },
  { title: 'Waiting in line', format: formatCount, least: 10, series: [
    { name: 'Waiting', color: '--ink-soft', read: (r, f) => r.layout.nodeIds.reduce((sum, id) => sum + r.node(f, id, NodeColumn.QueueDepth), 0) },
  ] },
]

/** Four small charts with one time axis. The numbers show the pointer's moment, or else the playhead's. */
export function Charts() {
  const { recording, frame, simulator } = useMoment()
  const [hover, setHover] = useState<number | null>(null)
  const length = timelineLength(simulator.simTime)
  const shown = hover === null ? frame : Math.min(frame, Math.floor((hover * length) / FRAME_MICROS))
  if (!recording) return <p className="caption border-b border-line px-4 py-6 text-center">Press Play to see charts.</p>
  return (
    <div className="grid grid-cols-2 border-b border-line lg:grid-cols-4" onPointerLeave={() => setHover(null)}>
      {CHARTS.map((chart) => (
        <figure key={chart.title} className="border-line px-3 py-2 not-last:border-r">
          <figcaption className="flex flex-wrap items-baseline gap-x-3 text-[12px]">
            <span className="font-medium">{chart.title}</span>
            {chart.series.map((series) => (
              <span key={series.name} className="tabular flex items-center gap-1 text-soft">
                <svg width="12" height="4" aria-hidden><line x1="0" x2="12" y1="2" y2="2" stroke={`var(${series.color})`} strokeWidth="2" strokeDasharray={series.dash?.join(' ')} /></svg>
                {chart.series.length > 1 && `${series.name} `}{chart.format(series.read(recording, shown))}
              </span>
            ))}
            {hover !== null && <span className="tabular ml-auto text-faint">{formatTime(shown * FRAME_MICROS)}</span>}
          </figcaption>
          <Plot chart={chart} recording={recording} frame={frame} length={length} hover={hover} onHover={setHover} />
        </figure>
      ))}
    </div>
  )
}

type PlotProps = { chart: Chart; recording: Recording; frame: number; length: number; hover: number | null; onHover: (share: number) => void }

function Plot({ chart, recording, frame, length, hover, onHover }: PlotProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = canvas.current!
    const ratio = window.devicePixelRatio
    const { clientWidth: width, clientHeight: height } = element
    element.width = Math.round(width * ratio)
    element.height = Math.round(height * ratio)
    const pen = element.getContext('2d')!
    pen.scale(ratio, ratio)
    const style = getComputedStyle(element)
    const color = (name: string): string => style.getPropertyValue(name).trim()
    const step = Math.max(1, Math.floor(length / FRAME_MICROS / width))
    const lines = chart.series.map((series) => {
      const points: number[] = []
      for (let i = 0; i <= frame; i += step) points.push(series.read(recording, i))
      return points
    })
    const top = niceTop(lines.reduce((most, points) => points.reduce((a, b) => Math.max(a, b), most), chart.least))
    pen.strokeStyle = color('--line')
    for (const y of [0.5, height / 2, height - 0.5]) {
      pen.beginPath()
      pen.moveTo(0, y)
      pen.lineTo(width, y)
      pen.stroke()
    }
    pen.lineWidth = 2
    pen.lineJoin = 'round'
    lines.forEach((points, i) => {
      pen.strokeStyle = color(chart.series[i].color)
      pen.setLineDash(chart.series[i].dash ?? [])
      pen.beginPath()
      points.forEach((value, k) => pen.lineTo(((k * step * FRAME_MICROS) / length) * width, height - 1 - (value / top) * (height - 3)))
      pen.stroke()
    })
    pen.setLineDash([])
    if (hover !== null) {
      pen.fillStyle = color('--ink')
      pen.fillRect(hover * width, 0, 1, height)
    }
    pen.font = `10px ${style.fontFamily}`
    pen.fillStyle = color('--ink-faint')
    pen.textAlign = 'right'
    pen.fillText(chart.format(top), width - 2, 11)
  }, [chart, recording, frame, length, hover, recording.version])
  return (
    <canvas
      ref={canvas} className="mt-1 h-16 w-full" role="img" aria-label={`${chart.title} over time`}
      onPointerMove={(event) => {
        const box = event.currentTarget.getBoundingClientRect()
        onHover(Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)))
      }}
    />
  )
}

/** Rounds up to 1, 2 or 5 times a power of ten. */
function niceTop(value: number): number {
  const power = 10 ** Math.floor(Math.log10(value))
  return ([1, 2, 5, 10].find((factor) => factor * power >= value) ?? 10) * power
}
