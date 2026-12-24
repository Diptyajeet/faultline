import { MICROS_PER_SECOND, Runner } from '@faultline/engine'
import type { FromWorker, ToWorker } from './messages'

/**
 * Runs the simulation away from the page, so a heavy design cannot make the
 * interface stutter. It works in short slices and looks at new messages in between.
 */
const SLICE = MICROS_PER_SECOND / 2

let job = 0
let runner: Runner | null = null
let goal = 0
let sliceIsPlanned = false

const send = (message: FromWorker, transfer: Transferable[] = []): void =>
  (self as unknown as { postMessage(message: FromWorker, transfer: Transferable[]): void }).postMessage(message, transfer)

/** A message to itself is faster than setTimeout, which browsers slow down. */
const channel = new MessageChannel()
channel.port1.onmessage = () => {
  sliceIsPlanned = false
  if (!runner || runner.now >= goal) return
  const batch = runner.runUntil(Math.min(goal, Math.max(0, runner.now) + SLICE))
  send({ type: 'frames', job, batch, simTime: runner.now }, [batch.data.buffer as ArrayBuffer])
  planSlice()
}

function planSlice(): void {
  if (sliceIsPlanned) return
  sliceIsPlanned = true
  channel.port2.postMessage(null)
}

self.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'start') {
    job = data.job
    runner = new Runner(data.design, data.seed, data.faults)
    goal = 0
    return send({ type: 'started', job, layout: runner.layout })
  }
  if (!runner || data.job !== job) return
  switch (data.type) {
    case 'runUntil':
      goal = Math.max(goal, data.simTime)
      return planSlice()
    case 'addFault': {
      const validUntil = runner.addFault(data.fault)
      if (validUntil !== null) send({ type: 'rewound', job, validUntil })
      return planSlice()
    }
    case 'hash': {
      const present = runner.now
      runner.seek(data.simTime)
      send({ type: 'hash', job, request: data.request, hash: runner.hash() })
      runner.seek(present)
    }
  }
}
