import type { FaultEvent, FaultType } from '@faultline/engine'
import type { Design, PlacedNode } from '@faultline/shared'

/** What is measured in each run. Every goal must be reached with every seed. */
export type Goals = {
  /** Share of requests that must succeed, 0 to 1. */
  success: number
  p95Ms?: number
  /** Messages that may still be waiting in queues at the end. Also forbids giving up on messages. */
  leftInQueues?: number
  /** Average dollars a month. */
  budget: number
}

export type Challenge = {
  id: string
  title: string
  /** One sentence for the list. */
  summary: string
  /** What happens, told to the player. */
  story: string
  hint: string
  start: Design
  seconds: number
  goals: Goals
  /** What goes wrong. It depends on the design, because the player may add or replace components. */
  faults: ScriptedFault[]
  /**
   * Work that every request needs. Without this, the cheapest answer would be to
   * remove the database. Each route from the traffic to its end must pass through
   * a component that is at least this slow.
   */
  required: Requirement[]
}

export type ScriptedFault = {
  second: number
  type: FaultType
  /** Every component this is true for is hit. */
  hits: (node: PlacedNode) => boolean
  params?: FaultEvent['params']
}

export type Requirement = { text: string; isMetBy: (node: PlacedNode) => boolean }
