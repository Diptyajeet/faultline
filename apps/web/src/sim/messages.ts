import type { DesignSnapshot, FaultEvent, FrameBatch, FrameLayout } from '@faultline/engine'

/** Messages between the page and the simulation worker. */
export type ToWorker =
  | { type: 'start'; job: number; design: DesignSnapshot; seed: number; faults: FaultEvent[] }
  | { type: 'runUntil'; job: number; simTime: number }
  | { type: 'addFault'; job: number; fault: FaultEvent }
  | { type: 'hash'; job: number; request: number; simTime: number }

export type FromWorker =
  | { type: 'started'; job: number; layout: FrameLayout }
  | { type: 'frames'; job: number; batch: FrameBatch; simTime: number }
  /** A late fault made everything after this moment out of date. */
  | { type: 'rewound'; job: number; validUntil: number }
  | { type: 'hash'; job: number; request: number; hash: string }
