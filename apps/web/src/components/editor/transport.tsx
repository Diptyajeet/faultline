'use client'
import { FRAMES_PER_SECOND, SystemColumn } from '@faultline/engine'
import { SPEEDS } from '@faultline/shared'
import { ChartNoAxesCombined, History, Pause, Play, RotateCcw, Save, StepBack, StepForward } from 'lucide-react'
import { useMemo } from 'react'
import { formatCount, formatMoney, formatMs, formatPercent, formatTime } from '@/lib/format'
import { playFromStart, restart, saveReplay, setSpeed, stepFrames, togglePlay } from './actions'
import { Charts } from './charts'
import { sameBehaviour, useDesign, useMoment, useRun, useSession, useUi } from './session'
import { Timeline } from './timeline'

export function Transport() {
  const session = useSession()
  const run = useRun()
  const design = useDesign()
  const { simulator } = useMoment()
  const charts = useUi((ui) => ui.charts)
  const changed = useMemo(() => run !== null && !sameBehaviour(run.design, design), [run, design])
  const { canRun } = session
  const shownSeed = run?.seed ?? session.script?.seed ?? 1
  return (
    <footer className="shrink-0 border-t border-line bg-surface">
      {charts && <Charts />}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 pt-2">
        <div className="flex items-center gap-1">
          <button type="button" className="button button-strong w-24" disabled={!canRun} onClick={() => togglePlay(session)} data-testid="play">
            {simulator.playing ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}{simulator.playing ? 'Pause' : 'Play'}
          </button>
          <button type="button" className="icon-button" aria-label="Restart" title="Restart (R)" disabled={!canRun || !run} onClick={() => playFromStart(session)}><RotateCcw size={15} /></button>
          <button type="button" className="icon-button max-sm:hidden" aria-label="One frame back" title="One frame back (,)" disabled={!canRun || !run} onClick={() => stepFrames(session, -1)}><StepBack size={15} /></button>
          <button type="button" className="icon-button max-sm:hidden" aria-label="One frame forward" title="One frame forward (.)" disabled={!canRun || !run} onClick={() => stepFrames(session, 1)}><StepForward size={15} /></button>
        </div>
        <output className="tabular w-16 text-[15px] font-semibold" aria-label="Simulated time" data-testid="time">{formatTime(simulator.simTime)}</output>
        <label className="flex items-center gap-1.5 text-[12px] text-soft">Speed
          <select className="input w-[72px]" value={simulator.speed} disabled={!canRun || !run} onChange={(event) => setSpeed(session, Number(event.target.value))}>
            {SPEEDS.map((speed) => <option key={speed} value={speed}>{speed}x</option>)}
          </select>
        </label>
        {session.canBreak && <SeedInput key={shownSeed} seed={shownSeed} />}
        <Readouts />
        <div className="ml-auto flex items-center">
        {session.canBreak && <button type="button" className="icon-button" aria-label="Save a replay" title="Save a replay of this run" disabled={!run} onClick={() => saveReplay(session)}><Save size={15} /></button>}
        <button type="button" className="icon-button" aria-label="Replays" title="Replays on this device" onClick={() => session.ui.set({ dialog: 'replays' })}><History size={15} /></button>
        <button type="button" className="button button-plain" aria-expanded={charts} onClick={() => session.ui.set({ charts: !charts })}>
          <ChartNoAxesCombined size={15} aria-hidden />Charts
        </button>
        </div>
      </div>
      <div className="flex items-center gap-3 px-3 pt-1 pb-2.5"><Timeline /></div>
      {simulator.versionMismatch && !session.canBreak ? (
        <p className="border-t border-line bg-raised px-3 py-1.5 text-[13px]" role="status">This replay was recorded with another version of the simulator, so it cannot be shown exactly. Copy the design to run it again.</p>
      ) : simulator.versionMismatch ? (
        <Notice text="This run was recorded with another version of the simulator, so it cannot be shown exactly." action="Run it again" onAction={() => restart(session)} disabled={!canRun} />
      ) : changed && (
        <Notice text="Design changed. Restart to apply." action="Restart" onAction={() => restart(session)} disabled={!canRun} />
      )}
    </footer>
  )
}

function Notice({ text, action, onAction, disabled }: { text: string; action: string; onAction: () => void; disabled: boolean }) {
  return (
    <div className="flex items-center gap-3 border-t border-line bg-raised px-3 py-1.5 text-[13px]" role="status">
      {text}<button type="button" className="button h-7" disabled={disabled} onClick={onAction}>{action}</button>
    </div>
  )
}

function SeedInput({ seed }: { seed: number }) {
  const session = useSession()
  const apply = (text: string): void => {
    const value = Math.floor(Number(text))
    if (value >= 0 && value <= 4_294_967_295 && value !== seed) restart(session, value)
  }
  return (
    <label className="flex items-center gap-1.5 text-[12px] text-soft max-lg:hidden" title="The same seed and design always give the same run.">Seed
      <input className="input tabular w-20" inputMode="numeric" defaultValue={seed} disabled={!session.canRun}
        onBlur={(event) => apply(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
    </label>
  )
}

function Readouts() {
  const { recording, frame } = useMoment()
  // Before the first run the places are kept free, so nothing jumps on Play.
  const isLive = recording !== null && frame >= 0
  const lastSecond = (column: number): number => recording?.sum((i) => recording.system(i, column), frame, FRAMES_PER_SECOND) ?? 0
  const completed = lastSecond(SystemColumn.Completed)
  const failed = lastSecond(SystemColumn.Failed)
  const now = (column: number): number => recording?.system(frame, column) ?? 0
  /** Without a single answer there is no response time, and 0 ms would look like a fast one. */
  const time = (column: number): string => (now(column) > 0 ? formatMs(now(column)) : '–')
  const values = [
    ['Answered', `${formatCount(completed)}/s`],
    ['Errors', formatPercent(completed + failed > 0 ? failed / (completed + failed) : 0)],
    ['p50', time(SystemColumn.P50Ms)],
    ['p95', time(SystemColumn.P95Ms)],
    ['p99', time(SystemColumn.P99Ms)],
    ['Cost', `${formatMoney(now(SystemColumn.MonthlyCost))}/mo`],
  ]
  return (
    <dl className="tabular flex flex-wrap gap-x-4 gap-y-1" data-testid="readouts">
      {values.map(([label, value]) => (
        <div key={label} className="flex min-w-14 flex-col leading-tight"><dt className="text-[11px] text-faint">{label}</dt><dd className="text-[13px] font-medium">{isLive ? value : '–'}</dd></div>
      ))}
    </dl>
  )
}
