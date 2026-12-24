import { ENGINE_VERSION, FRAME_MICROS, MICROS_PER_SECOND } from '@faultline/engine'
import type { RunRecord } from '@faultline/shared'
import { LIMITS } from '@faultline/shared'
import type { FromWorker, ToWorker } from './messages'
import { Recording } from './recording'

export const RUN_LIMIT = LIMITS.runSeconds * MICROS_PER_SECOND
/** How far ahead of the shown moment the worker computes, in real time. */
const LOOKAHEAD_MS = 1500

/**
 * Follows a run record: gives the work to the worker, keeps the results, and
 * knows which moment to show. It never decides anything about the run itself,
 * so it works the same for my own clicks and for those of others in the room.
 */
export class Simulator {
  recording: Recording | null = null
  /** The moment being shown, in simulated microseconds. */
  simTime = 0
  playing = false
  speed = 1
  /** The run was made by another version of the engine, so it cannot be repeated here. */
  versionMismatch = false
  /** Difference between the server's clock and this one, in milliseconds. */
  clockOffset = 0
  /** Dots on the canvas right now. Only measured, never used. */
  dotsShown = 0

  private worker: Worker | null = null
  private job = 0
  private run: RunRecord | null = null
  private sentFaults = new Set<string>()
  private requested = 0
  private animation = 0
  private hashRequests = new Map<number, (hash: string) => void>()
  private nextHashRequest = 0
  private readonly frameListeners = new Set<() => void>()
  private readonly paintListeners = new Set<() => void>()
  private shownFrame = -1

  /** Called when the shown moment moves to another frame, at most ten times a simulated second. */
  onFrame(listener: () => void): () => void {
    this.frameListeners.add(listener)
    return () => this.frameListeners.delete(listener)
  }

  /** Called before every repaint of the screen. */
  onPaint(listener: () => void): () => void {
    this.paintListeners.add(listener)
    this.wake()
    return () => this.paintListeners.delete(listener)
  }

  /** Index of the shown frame, or -1 before the first one. */
  get frame(): number {
    if (!this.recording) return -1
    return Math.min(this.recording.frameCount, Math.floor(this.simTime / FRAME_MICROS)) - 1
  }

  get computedUntil(): number {
    return (this.recording?.frameCount ?? 0) * FRAME_MICROS
  }

  get record(): RunRecord | null {
    return this.run
  }

  now(): number {
    return Date.now() + this.clockOffset
  }

  follow(run: RunRecord | null): void {
    const isNew = run?.runId !== this.run?.runId
    this.run = run
    // Loaded before the first run, so that a run can also start after the connection is lost.
    if (!this.worker) {
      this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
      this.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => this.receive(data)
    }
    if (!run) {
      this.recording = null
      this.simTime = 0
      this.playing = false
      return this.notify()
    }
    this.versionMismatch = run.engineVersion !== ENGINE_VERSION
    if (this.versionMismatch) return this.notify()
    if (isNew) this.start(run)
    for (const fault of run.faults) {
      if (this.sentFaults.has(fault.id)) continue
      this.sentFaults.add(fault.id)
      this.send({ type: 'addFault', job: this.job, fault })
    }
    this.playing = run.playback.playing
    this.speed = run.playback.speed
    this.updateTime()
    this.wake()
    this.notify()
  }

  private start(run: RunRecord): void {
    this.recording = null
    this.requested = 0
    this.shownFrame = -1
    this.sentFaults = new Set(run.faults.map((fault) => fault.id))
    this.send({ type: 'start', job: ++this.job, design: run.design, seed: run.seed, faults: run.faults })
  }

  private send(message: ToWorker): void {
    this.worker?.postMessage(message)
  }

  private receive(message: FromWorker): void {
    if (message.job !== this.job) return
    switch (message.type) {
      case 'started':
        this.recording = new Recording(message.layout)
        break
      case 'frames':
        this.recording?.add(message.batch)
        break
      case 'rewound':
        this.recording?.cutAfter(message.validUntil)
        return
      case 'hash':
        this.hashRequests.get(message.request)?.(message.hash)
        this.hashRequests.delete(message.request)
        return
    }
    this.wake()
    this.updateTime()
    this.notify()
  }

  /** Works out the shown moment from the shared playback record. */
  private updateTime(): void {
    if (!this.run) return
    const { playing, simTime, speed, serverTime } = this.run.playback
    const elapsed = playing ? Math.max(0, this.now() - serverTime) * 1000 * speed : 0
    const wanted = Math.min(RUN_LIMIT, simTime + elapsed)
    const ahead = Math.min(RUN_LIMIT, wanted + LOOKAHEAD_MS * 1000 * (playing ? speed : 0.1))
    if (ahead > this.requested) {
      // Ask in steps of at least half a second, not on every repaint.
      this.requested = Math.min(RUN_LIMIT, ahead + MICROS_PER_SECOND / 2)
      this.send({ type: 'runUntil', job: this.job, simTime: Math.ceil(this.requested) })
    }
    // While the worker catches up, show the latest moment that is ready.
    this.simTime = Math.min(wanted, this.computedUntil)
  }

  private readonly step = (): void => {
    this.animation = 0
    this.updateTime()
    if (this.frame !== this.shownFrame) {
      this.shownFrame = this.frame
      this.notify()
    }
    this.paintListeners.forEach((listener) => listener())
    const catchingUp = this.run !== null && !this.playing && this.simTime < this.run.playback.simTime
    if (this.playing || catchingUp) this.wake()
  }

  /** Repaints once, and keeps going while something moves. */
  wake(): void {
    if (this.animation === 0) this.animation = requestAnimationFrame(this.step)
  }

  private version = 0
  /** Changes whenever listeners are called, for useSyncExternalStore. */
  readonly getVersion = (): number => this.version

  private notify(): void {
    this.version++
    this.frameListeners.forEach((listener) => listener())
  }

  /** Checksum of the simulation's state at a moment. Tests use it to compare browsers. */
  hashAt(simTime: number): Promise<string> {
    const request = this.nextHashRequest++
    return new Promise((resolve) => {
      this.hashRequests.set(request, resolve)
      this.send({ type: 'hash', job: this.job, request, simTime })
    })
  }

  destroy(): void {
    cancelAnimationFrame(this.animation)
    this.worker?.terminate()
    this.worker = null
    this.frameListeners.clear()
    this.paintListeners.clear()
  }
}
