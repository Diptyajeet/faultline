import { Phase } from './call-table'
import type { Simulation } from './simulation'
import { EventType } from './simulation'
import { chooseEdge } from './components/load-balancer'
import { msToMicros, secondsToMicros } from './time'
import { BreakerState, Reason } from './types'

/**
 * Everything that happens between two components: delay, loss, timeouts,
 * retries and circuit breakers.
 *
 * Life of a call: startCall -> launchCall -> Arrive at the receiver -> respond
 * -> onResponse (or onTimeout, if that comes first) -> finishAttempt, which
 * either tries again or tells the caller.
 */

/** Without a timeout, a lost message is noticed only when the operating system gives up. */
const LOST_CONNECTION_MICROS = secondsToMicros(60)
const BREAKER_WINDOW_MICROS = secondsToMicros(5)
const BREAKER_MIN_CALLS = 10
const BREAKER_PROBES = 3

/** Starts a call on behalf of `parent`. */
export function startCall(sim: Simulation, edge: number, parent: number): void {
  launchCall(sim, sim.calls.add(edge, sim.topology.edgeTo[edge], parent, 0, sim.now))
}

/** Sends one attempt. Also used for retries, whose row waits until the backoff ends. */
export function launchCall(sim: Simulation, call: number): void {
  const { calls } = sim
  if (!calls.parentIsAlive(call)) return discard(sim, call)
  const edge = calls.edge[call]
  const state = sim.edges[edge]
  const config = sim.topology.edges[edge].config
  calls.startedAt[call] = sim.now
  if (config.breaker && !breakerAllows(sim, edge)) return sim.scheduleCall(0, EventType.Rejected, call)

  state.outstanding++
  state.frameSent++
  if (config.timeoutMs > 0) sim.scheduleCall(msToMicros(config.timeoutMs), EventType.Timeout, call)
  if (isLost(sim, edge)) {
    calls.receiverDone[call] = 1
    noticeLoss(sim, call)
  } else {
    sim.scheduleCall(travelTime(sim, edge), EventType.Arrive, call)
  }
}

/** The receiver answers. Reason.None means success. */
export function respond(sim: Simulation, call: number, reason: number): void {
  const { calls } = sim
  const node = sim.nodes[calls.node[call]]
  if (reason === Reason.None) node.frameCompleted++
  else node.frameFailed++
  calls.phase[call] = Phase.Finished
  calls.receiverDone[call] = 1
  if (calls.callerDone[call] === 1) return calls.releaseIfFinished(call)
  calls.succeeded[call] = reason === Reason.None ? 1 : 0
  calls.reason[call] = reason
  const edge = calls.edge[call]
  if (isLost(sim, edge)) noticeLoss(sim, call)
  else sim.scheduleCall(travelTime(sim, edge), EventType.Response, call)
}

export function onResponse(sim: Simulation, call: number): void {
  if (sim.calls.callerDone[call] === 1) return
  finishAttempt(sim, call, sim.calls.succeeded[call] === 1 ? Reason.None : sim.calls.reason[call])
}

export function onTimeout(sim: Simulation, call: number): void {
  if (sim.calls.callerDone[call] === 1) return
  finishAttempt(sim, call, Reason.Timeout)
}

/** The breaker was open, so nothing was sent. Trying again at once would be pointless. */
export function onRejected(sim: Simulation, call: number): void {
  const { calls } = sim
  const parent = calls.parentIsAlive(call) ? calls.parent[call] : -1
  sim.edges[calls.edge[call]].frameFailed++
  discard(sim, call)
  if (parent >= 0) sim.onDownstreamResult(parent, Reason.BreakerOpen)
}

/** The caller stops waiting for this attempt, with a result or without. */
function finishAttempt(sim: Simulation, call: number, reason: number): void {
  const { calls } = sim
  const edge = calls.edge[call]
  const state = sim.edges[edge]
  const config = sim.topology.edges[edge].config
  const parent = calls.parentIsAlive(call) ? calls.parent[call] : -1
  const attempt = calls.attempt[call]

  state.outstanding--
  if (reason === Reason.None) state.frameSucceeded++
  else state.frameFailed++
  if (config.breaker) tellBreaker(sim, edge, reason !== Reason.None, calls.startedAt[call])
  calls.callerDone[call] = 1
  calls.releaseIfFinished(call)

  if (parent < 0) return
  if (reason === Reason.None || attempt >= config.retries) return sim.onDownstreamResult(parent, reason)

  // A load balancer may send the retry to another target.
  const from = sim.topology.edgeFrom[edge]
  const isBalancer = sim.topology.nodes[from].kind === 'loadBalancer'
  const nextEdge = isBalancer ? chooseEdge(sim, from) : edge
  if (nextEdge < 0) return sim.onDownstreamResult(parent, Reason.NoRoute)
  const retry = calls.add(nextEdge, sim.topology.edgeTo[nextEdge], parent, attempt + 1, sim.now)
  sim.scheduleCall(backoff(sim, edge, attempt), EventType.Retry, retry)
}

function discard(sim: Simulation, call: number): void {
  sim.calls.callerDone[call] = 1
  sim.calls.receiverDone[call] = 1
  sim.calls.releaseIfFinished(call)
}

function backoff(sim: Simulation, edge: number, attempt: number): number {
  let wait = msToMicros(sim.topology.edges[edge].config.backoffMs)
  for (let i = 0; i < attempt; i++) wait *= 2
  // Half fixed, half random, so clients that failed together do not all return together.
  return Math.round(wait / 2 + sim.random.fraction(edgeStream(sim, edge)) * (wait / 2))
}

function isLost(sim: Simulation, edge: number): boolean {
  const state = sim.edges[edge]
  if (state.cut) return true
  return sim.random.chance(edgeStream(sim, edge), Math.max(state.dropRate, sim.topology.edges[edge].config.packetLoss))
}

function noticeLoss(sim: Simulation, call: number): void {
  if (sim.topology.edges[sim.calls.edge[call]].config.timeoutMs > 0) return
  sim.scheduleCall(LOST_CONNECTION_MICROS, EventType.Timeout, call)
}

function travelTime(sim: Simulation, edge: number): number {
  const { latencyMs, jitterMs } = sim.topology.edges[edge].config
  const jitter = jitterMs > 0 ? (sim.random.fraction(edgeStream(sim, edge)) * 2 - 1) * jitterMs : 0
  return Math.max(0, msToMicros(latencyMs + jitter)) + sim.edges[edge].extraLatency
}

const edgeStream = (sim: Simulation, edge: number): number => sim.nodes.length + edge

// --- Circuit breaker ---------------------------------------------------------

function breakerAllows(sim: Simulation, edge: number): boolean {
  const state = sim.edges[edge]
  if (state.breaker === BreakerState.Closed) return true
  if (state.breaker === BreakerState.Open) {
    const openFor = secondsToMicros(sim.topology.edges[edge].config.breakerOpenSeconds)
    if (sim.now - state.breakerSince < openFor) return false
    setBreaker(sim, edge, BreakerState.HalfOpen)
  }
  // Half-open: let a few calls through to see whether the target is back.
  if (state.probesRunning >= BREAKER_PROBES) return false
  state.probesRunning++
  return true
}

function tellBreaker(sim: Simulation, edge: number, failed: boolean, startedAt: number): void {
  const state = sim.edges[edge]
  // Results of calls sent before the last change say nothing about the present.
  if (state.breaker === BreakerState.Open || startedAt < state.breakerSince) return
  if (state.breaker === BreakerState.HalfOpen) {
    if (failed) return setBreaker(sim, edge, BreakerState.Open)
    if (++state.windowCalls >= BREAKER_PROBES) setBreaker(sim, edge, BreakerState.Closed)
    return
  }
  if (sim.now - state.windowStart >= BREAKER_WINDOW_MICROS) {
    state.windowStart = sim.now
    state.windowCalls = 0
    state.windowFailures = 0
  }
  state.windowCalls++
  if (failed) state.windowFailures++
  const threshold = sim.topology.edges[edge].config.breakerThreshold
  if (state.windowCalls >= BREAKER_MIN_CALLS && state.windowFailures >= state.windowCalls * threshold) {
    setBreaker(sim, edge, BreakerState.Open)
  }
}

function setBreaker(sim: Simulation, edge: number, breaker: number): void {
  const state = sim.edges[edge]
  state.breaker = breaker
  state.breakerSince = sim.now
  state.windowStart = sim.now
  state.windowCalls = 0
  state.windowFailures = 0
  state.probesRunning = 0
  sim.record({ type: 'breaker', target: sim.topology.edges[edge].id, value: breaker })
}
