import { Phase } from '../call-table'
import { respond } from '../connection'
import type { Simulation } from '../simulation'
import { EventType } from '../simulation'
import type { ExternalApiState } from '../state'
import { MICROS_PER_SECOND, msToMicros } from '../time'
import { Reason } from '../types'
import type { ExternalApiConfig } from '../types'

/**
 * Somebody else's service. It never runs out of capacity here, but it may fail
 * or refuse calls above its rate limit. The limit is a token bucket: tokens
 * refill steadily, up to one second's worth, and each call takes one.
 */
const configOf = (sim: Simulation, index: number): ExternalApiConfig =>
  sim.topology.nodes[index].config as ExternalApiConfig

export function arriveAtExternalApi(sim: Simulation, index: number, call: number): void {
  const state = sim.nodes[index] as ExternalApiState
  const config = configOf(sim, index)
  if (config.rateLimit > 0) {
    const refill = ((sim.now - state.tokensAt) * config.rateLimit) / MICROS_PER_SECOND
    state.tokens = Math.min(Math.max(1, config.rateLimit), state.tokens + refill)
    state.tokensAt = sim.now
    if (state.tokens < 1) return respond(sim, call, Reason.RateLimited)
    state.tokens--
  }
  sim.calls.phase[call] = Phase.Working
  const mean = msToMicros(config.latencyMs)
  const work = config.spread === 'natural' ? sim.random.exponential(index, mean) : mean
  sim.scheduleCall(work + state.extraLatency, EventType.WorkDone, call)
}

export function onExternalApiDone(sim: Simulation, index: number, call: number): void {
  const failed = sim.nodes[index].down || sim.random.chance(index, configOf(sim, index).errorRate)
  respond(sim, call, failed ? Reason.RemoteError : Reason.None)
}
