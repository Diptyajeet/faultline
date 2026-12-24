import { Phase } from '../call-table'
import { respond, startCall } from '../connection'
import type { Simulation } from '../simulation'
import { EventType } from '../simulation'
import type { CacheState } from '../state'
import { msToMicros, secondsToMicros } from '../time'
import { Reason } from '../types'
import type { CacheConfig } from '../types'

/**
 * A read-through cache: it answers reads it knows and passes everything else to
 * the component behind it. In 'hitRate' mode it hits at a chosen rate. In
 * 'capacity' mode it really stores items, so the hit rate follows from the
 * capacity, the expiry time and how popular the items are.
 */

const configOf = (sim: Simulation, index: number): CacheConfig => sim.topology.nodes[index].config as CacheConfig
const stateOf = (sim: Simulation, index: number): CacheState => sim.nodes[index] as CacheState

export function arriveAtCache(sim: Simulation, index: number, call: number): void {
  const state = stateOf(sim, index)
  const config = configOf(sim, index)
  if (state.down) {
    if (config.whenDown === 'fail') return respond(sim, call, Reason.Refused)
    return passOn(sim, index, call)
  }
  sim.calls.phase[call] = Phase.Working
  sim.scheduleCall(msToMicros(config.responseTimeMs) + state.extraLatency, EventType.WorkDone, call)
}

export function onCacheRead(sim: Simulation, index: number, call: number): void {
  const state = stateOf(sim, index)
  const config = configOf(sim, index)
  if (sim.calls.isWrite[call] === 0 && !state.down && isHit(sim, index, state, config, sim.calls.key[call])) {
    state.frameSpecial++
    return respond(sim, call, Reason.None)
  }
  passOn(sim, index, call)
}

function isHit(sim: Simulation, index: number, state: CacheState, config: CacheConfig, key: number): boolean {
  if (config.mode === 'hitRate') {
    // After a flush the cache fills up again during one expiry time.
    const warmth = Math.min(1, (sim.now - state.flushedAt) / Math.max(1, secondsToMicros(config.expirySeconds)))
    return sim.random.chance(index, config.hitRate * warmth)
  }
  const expiresAt = state.items.get(key)
  if (expiresAt === undefined) return false
  if (expiresAt <= sim.now) {
    state.items.delete(key)
    return false
  }
  if (config.eviction === 'lru') {
    // A Map remembers insertion order, so inserting again marks the item as just used.
    state.items.delete(key)
    state.items.set(key, expiresAt)
  }
  return true
}

function passOn(sim: Simulation, index: number, call: number): void {
  const outgoing = sim.topology.outgoing[index]
  if (outgoing.length === 0) return respond(sim, call, Reason.NoRoute)
  sim.calls.phase[call] = Phase.Calling
  startCall(sim, outgoing[0], call)
}

export function onCacheResult(sim: Simulation, index: number, call: number, reason: number): void {
  const state = stateOf(sim, index)
  if (reason === Reason.None && !state.down) store(sim, index, state, sim.calls.key[call])
  respond(sim, call, reason)
}

function store(sim: Simulation, index: number, state: CacheState, key: number): void {
  const config = configOf(sim, index)
  if (config.mode !== 'capacity' || config.capacity <= 0) return
  state.items.delete(key)
  if (state.items.size >= config.capacity) {
    const oldest = state.items.keys().next().value
    if (oldest !== undefined) state.items.delete(oldest)
  }
  state.items.set(key, sim.now + secondsToMicros(config.expirySeconds))
}

export function flushCache(sim: Simulation, index: number): void {
  const state = stateOf(sim, index)
  state.items.clear()
  state.flushedAt = sim.now
}
