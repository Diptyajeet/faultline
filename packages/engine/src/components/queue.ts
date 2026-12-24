import { Phase } from '../call-table'
import { respond, startCall } from '../connection'
import type { Simulation } from '../simulation'
import { EventType } from '../simulation'
import type { QueueState } from '../state'
import { secondsToMicros } from '../time'
import { Reason } from '../types'
import type { QueueConfig } from '../types'
import { joinLine, leaveLine, lineLength } from '../waiting-line'

/**
 * The sender gets its answer as soon as the message is stored. Consumers then
 * deliver messages at their own pace. This is how a queue absorbs a spike: the
 * work arrives later instead of failing now.
 */

const configOf = (sim: Simulation, index: number): QueueConfig => sim.topology.nodes[index].config as QueueConfig
const stateOf = (sim: Simulation, index: number): QueueState => sim.nodes[index] as QueueState

export function arriveAtQueue(sim: Simulation, index: number, call: number): void {
  const { calls } = sim
  const state = stateOf(sim, index)
  const { capacity } = configOf(sim, index)
  if (capacity > 0 && lineLength(state.line) >= capacity) return respond(sim, call, Reason.QueueFull)
  // The message lives on after the sender's call ends, so it gets its own row.
  const message = calls.add(-1, index, -1, 0, sim.now)
  calls.callerDone[message] = 1
  calls.key[message] = calls.key[call]
  calls.isWrite[message] = calls.isWrite[call]
  calls.phase[message] = Phase.Waiting
  joinLine(state.line, message)
  respond(sim, call, Reason.None)
  deliverNext(sim, index)
}

export function deliverNext(sim: Simulation, index: number): void {
  const state = stateOf(sim, index)
  const outgoing = sim.topology.outgoing[index]
  if (state.down || outgoing.length === 0) return
  while (state.delivering < configOf(sim, index).consumers && lineLength(state.line) > 0) {
    const message = leaveLine(state.line)
    state.delivering++
    sim.calls.phase[message] = Phase.Calling
    startCall(sim, outgoing[sim.calls.step[message] % outgoing.length], message)
  }
}

export function onQueueResult(sim: Simulation, index: number, message: number, reason: number): void {
  const { calls } = sim
  const state = stateOf(sim, index)
  const config = configOf(sim, index)
  state.delivering--
  if (reason !== Reason.None && calls.step[message] < config.retryLimit) {
    calls.step[message]++
    calls.phase[message] = Phase.Travelling
    state.waitingAgain++
    sim.scheduleCall(secondsToMicros(config.redeliverySeconds), EventType.Redeliver, message)
  } else {
    if (reason !== Reason.None) giveUp(sim, index, state, config)
    calls.receiverDone[message] = 1
    calls.releaseIfFinished(message)
  }
  deliverNext(sim, index)
}

export function redeliver(sim: Simulation, message: number): void {
  const index = sim.calls.node[message]
  const state = stateOf(sim, index)
  state.waitingAgain--
  sim.calls.phase[message] = Phase.Waiting
  joinLine(state.line, message)
  deliverNext(sim, index)
}

function giveUp(sim: Simulation, index: number, state: QueueState, config: QueueConfig): void {
  state.frameFailed++
  if (!config.deadLetterQueue) return
  if (state.deadLetters === 0) sim.record({ type: 'deadLetter', target: sim.topology.nodes[index].id, value: 1 })
  state.deadLetters++
  state.frameSpecial++
}
