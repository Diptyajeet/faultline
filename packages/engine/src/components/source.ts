import { startCall } from '../connection'
import { wave } from '../math'
import { recordRequestEnd, recordRequestStart } from '../metrics'
import type { Simulation } from '../simulation'
import { EventType } from '../simulation'
import type { SourceState } from '../state'
import { MICROS_PER_SECOND, secondsToMicros } from '../time'
import { Reason } from '../types'
import type { SourceConfig } from '../types'

/**
 * Requests arrive at random moments with a chosen average rate (a Poisson
 * process). For a rate that changes, candidates arrive at the highest rate and
 * each is kept with probability (rate now) / (highest rate). This is called thinning.
 */
export function startSource(sim: Simulation, index: number): void {
  const config = sim.topology.nodes[index].config as SourceConfig
  const state = sim.nodes[index] as SourceState
  const highest = config.requestsPerSecond * highestMultiplier(config) * state.multiplier
  // A new epoch makes the candidate that is already scheduled out of date.
  state.arrivalEpoch++
  if (highest <= 0) return
  scheduleNext(sim, index, highest, state.arrivalEpoch)
}

function scheduleNext(sim: Simulation, index: number, highest: number, epoch: number): void {
  const gap = sim.random.exponential(index, MICROS_PER_SECOND / highest)
  sim.events.push(Math.max(0, sim.now) + gap, EventType.SourceArrival, index, epoch)
}

export function onSourceArrival(sim: Simulation, index: number, epoch: number): void {
  const state = sim.nodes[index] as SourceState
  if (state.arrivalEpoch !== epoch) return
  const config = sim.topology.nodes[index].config as SourceConfig
  const peak = highestMultiplier(config)
  scheduleNext(sim, index, config.requestsPerSecond * peak * state.multiplier, epoch)

  const keep = config.pattern === 'steady' || sim.random.chance(index, patternMultiplier(config, sim.now) / peak)
  if (keep && !state.down) createRequest(sim, index, config, state)
}

function createRequest(sim: Simulation, index: number, config: SourceConfig, state: SourceState): void {
  const { calls, random } = sim
  const request = calls.add(-1, index, -1, 0, sim.now)
  calls.callerDone[request] = 1
  calls.isWrite[request] = random.chance(index, config.readShare) ? 0 : 1
  calls.key[request] = chooseKey(random.fraction(index), config)
  state.frameArrivals++
  recordRequestStart(sim)
  const outgoing = sim.topology.outgoing[index]
  if (outgoing.length === 0) return onSourceResult(sim, index, request, Reason.NoRoute)
  state.nextEdge = (state.nextEdge + 1) % outgoing.length
  startCall(sim, outgoing[state.nextEdge], request)
}

/** The user has an answer, or has given up. */
export function onSourceResult(sim: Simulation, index: number, request: number, reason: number): void {
  const state = sim.nodes[index]
  if (reason === Reason.None) state.frameCompleted++
  else state.frameFailed++
  recordRequestEnd(sim, index, sim.now - sim.calls.startedAt[request], reason)
  sim.calls.receiverDone[request] = 1
  sim.calls.releaseIfFinished(request)
}

const highestMultiplier = (config: SourceConfig): number =>
  config.pattern === 'steady' ? 1 : Math.max(1, config.peakMultiplier)

function patternMultiplier(config: SourceConfig, now: number): number {
  const progress = now / secondsToMicros(config.periodSeconds)
  const extra = config.peakMultiplier - 1
  switch (config.pattern) {
    case 'steady': return 1
    case 'ramp': return 1 + extra * Math.min(1, progress)
    case 'wave': return 1 + extra * wave(progress)
    case 'spike': {
      // The middle fifth of every period runs at the peak.
      const phase = progress - Math.floor(progress)
      return phase >= 0.4 && phase < 0.6 ? config.peakMultiplier : 1
    }
  }
}

/**
 * Skewed popularity: squaring twice pushes values towards 0, so low-numbered
 * items are asked for far more often. The top 1% of items get about 32% of requests.
 */
function chooseKey(roll: number, config: SourceConfig): number {
  const position = config.keyPopularity === 'even' ? roll : roll * roll * roll * roll
  return Math.floor(position * config.keyCount)
}
