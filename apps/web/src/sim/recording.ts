import type { FrameBatch, FrameLayout, SimEvent } from '@faultline/engine'
import { EDGE_COLUMNS, FRAME_MICROS, NODE_COLUMNS, SYSTEM_COLUMNS } from '@faultline/engine'

/**
 * Everything measured so far in a run. The canvas, charts and event list all
 * read from here at the moment being shown, so going back in time is a lookup
 * and needs no new simulation.
 */
export class Recording {
  frameCount = 0
  events: SimEvent[] = []
  /** Goes up when existing content changes, for memoised readers. */
  version = 0
  private data: Float32Array
  private readonly nodeOffset = new Map<string, number>()
  private readonly edgeOffset = new Map<string, number>()

  constructor(readonly layout: FrameLayout) {
    this.data = new Float32Array(layout.stride * 512)
    layout.nodeIds.forEach((id, i) => this.nodeOffset.set(id, SYSTEM_COLUMNS + i * NODE_COLUMNS))
    const edgesStart = SYSTEM_COLUMNS + layout.nodeIds.length * NODE_COLUMNS
    layout.edgeIds.forEach((id, i) => this.edgeOffset.set(id, edgesStart + i * EDGE_COLUMNS))
  }

  add(batch: FrameBatch): void {
    const end = (batch.firstFrame + batch.frameCount) * batch.stride
    if (end > this.data.length) {
      const larger = new Float32Array(Math.max(end, this.data.length * 2))
      larger.set(this.data)
      this.data = larger
    }
    this.data.set(batch.data, batch.firstFrame * batch.stride)
    this.frameCount = Math.max(this.frameCount, batch.firstFrame + batch.frameCount)
    if (batch.events.length > 0) this.events = [...this.events, ...batch.events]
    this.version++
  }

  /** Drops everything after a moment, because a late fault changed it. */
  cutAfter(simTime: number): void {
    this.frameCount = Math.min(this.frameCount, Math.floor(simTime / FRAME_MICROS))
    this.events = this.events.filter((event) => event.time <= simTime)
    this.version++
  }

  has(id: string): boolean {
    return this.nodeOffset.has(id) || this.edgeOffset.has(id)
  }

  system(frame: number, column: number): number {
    return this.at(frame, column)
  }

  node(frame: number, id: string, column: number): number {
    const offset = this.nodeOffset.get(id)
    return offset === undefined ? 0 : this.at(frame, offset + column)
  }

  edge(frame: number, id: string, column: number): number {
    const offset = this.edgeOffset.get(id)
    return offset === undefined ? 0 : this.at(frame, offset + column)
  }

  /** Sum over the frames up to and including the given one. */
  sum(read: (frame: number) => number, frame: number, frames: number): number {
    let total = 0
    for (let i = Math.max(0, frame - frames + 1); i <= frame; i++) total += read(i)
    return total
  }

  private at(frame: number, offset: number): number {
    if (frame < 0 || frame >= this.frameCount) return 0
    return this.data[frame * this.layout.stride + offset]
  }
}
