import type { EngineSnapshot } from './simulation'
import { Simulation } from './simulation'
import { FRAME_MICROS, secondsToMicros } from './time'
import type { DesignSnapshot, FaultEvent, FrameBatch, FrameLayout, RunTotals } from './types'

const FIRST_INTERVAL = secondsToMicros(2)
const MAX_SNAPSHOTS = 48

/**
 * A run that can go back in time.
 *
 * It takes a snapshot at a regular interval. When there are too many, it drops
 * every second one and doubles the interval, so memory has a limit while every
 * part of the run stays close to some snapshot.
 */
export class Runner {
  private readonly simulation = new Simulation()
  private readonly start: EngineSnapshot
  private saved: EngineSnapshot[] = []
  private interval = FIRST_INTERVAL

  constructor(design: DesignSnapshot, seed: number, faults: readonly FaultEvent[] = []) {
    this.simulation.init(design, seed, faults)
    this.start = this.simulation.snapshot()
  }

  get now(): number {
    return this.simulation.now
  }

  get layout(): FrameLayout {
    return this.simulation.layout
  }

  get faults(): readonly FaultEvent[] {
    return this.simulation.faults
  }

  get snapshotCount(): number {
    return this.saved.length
  }

  /** Simulates forward. Returns only what is new since the last call. */
  runUntil(simTime: number): FrameBatch {
    const batches: FrameBatch[] = []
    for (;;) {
      const nextSnapshot = (this.saved.at(-1)?.now ?? 0) + this.interval
      if (nextSnapshot > simTime) break
      batches.push(this.simulation.runUntil(nextSnapshot))
      this.saved.push(this.simulation.snapshot())
      if (this.saved.length > MAX_SNAPSHOTS) this.thinOut()
    }
    batches.push(this.simulation.runUntil(simTime))
    return batches.length === 1 ? batches[0] : joinBatches(batches)
  }

  private thinOut(): void {
    this.interval *= 2
    this.saved = this.saved.filter((snapshot) => snapshot.now % this.interval === 0)
  }

  /** Puts the simulation at an earlier or later moment. Output of the repeated part is dropped. */
  seek(simTime: number): void {
    if (simTime < this.now) this.simulation.restore(this.latestBefore(simTime + 1))
    this.simulation.runUntil(simTime)
  }

  /**
   * Adds a fault at any moment. Returns the time from which earlier output is no
   * longer valid, or null if the fault is still in the future. The caller drops
   * frames that end after that time and runs forward again.
   */
  addFault(fault: FaultEvent): number | null {
    if (this.faults.some((known) => known.id === fault.id)) return null
    let validUntil: number | null = null
    this.saved = this.saved.filter((old) => old.now < fault.atSimTime)
    if (fault.atSimTime <= this.now) {
      const snapshot = this.latestBefore(fault.atSimTime)
      this.simulation.restore(snapshot)
      validUntil = Math.max(0, snapshot.now)
    }
    this.simulation.addFault(fault)
    return validUntil
  }

  private latestBefore(simTime: number): EngineSnapshot {
    return this.saved.findLast((snapshot) => snapshot.now < simTime) ?? this.start
  }

  totals(): RunTotals {
    return this.simulation.totals()
  }

  hash(): string {
    return this.simulation.hash()
  }
}

/** Number of whole frames that end at or before a time. */
export const framesUntil = (simTime: number): number => Math.floor(Math.max(0, simTime) / FRAME_MICROS)

function joinBatches(batches: FrameBatch[]): FrameBatch {
  const data = new Float32Array(batches.reduce((total, batch) => total + batch.data.length, 0))
  let at = 0
  for (const batch of batches) {
    data.set(batch.data, at)
    at += batch.data.length
  }
  return {
    firstFrame: batches[0].firstFrame,
    frameCount: batches.reduce((total, batch) => total + batch.frameCount, 0),
    stride: batches[0].stride,
    data,
    events: batches.flatMap((batch) => batch.events),
  }
}
