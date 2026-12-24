import { Phase } from '../call-table'
import { respond, startCall } from '../connection'
import { changeBusy } from '../metrics'
import type { Simulation } from '../simulation'
import { EventType } from '../simulation'
import { ServerState } from '../state'
import type { ServiceState } from '../state'
import { msToMicros, secondsToMicros } from '../time'
import { Reason } from '../types'
import type { ServiceConfig } from '../types'
import { joinLine, leaveLine, lineLength } from '../waiting-line'

/**
 * A service has instances, and each instance has a fixed number of slots. A
 * request keeps its slot while the service waits for a database or another
 * service. This is why one slow database can stop everything in front of it.
 */

const configOf = (sim: Simulation, index: number): ServiceConfig => sim.topology.nodes[index].config as ServiceConfig
const stateOf = (sim: Simulation, index: number): ServiceState => sim.nodes[index] as ServiceState
export const countReady = (state: ServiceState): number =>
  state.servers.reduce((count, server) => count + (server.state === ServerState.Ready ? 1 : 0), 0)

export function arriveAtService(sim: Simulation, index: number, call: number): void {
  const state = stateOf(sim, index)
  const config = configOf(sim, index)
  const instance = leastBusyInstance(state, config.concurrency)
  if (instance >= 0) return startWork(sim, index, call, instance)
  if (countReady(state) === 0) return respond(sim, call, Reason.Refused)
  if (config.queueLimit > 0 && lineLength(state.line) >= config.queueLimit) return respond(sim, call, Reason.QueueFull)
  sim.calls.phase[call] = Phase.Waiting
  joinLine(state.line, call)
}

function leastBusyInstance(state: ServiceState, concurrency: number): number {
  let best = -1
  for (let i = 0; i < state.servers.length; i++) {
    const server = state.servers[i]
    if (server.state !== ServerState.Ready || server.busy >= concurrency) continue
    if (best < 0 || server.busy < state.servers[best].busy) best = i
  }
  return best
}

function startWork(sim: Simulation, index: number, call: number, instance: number): void {
  const state = stateOf(sim, index)
  const config = configOf(sim, index)
  state.servers[instance].busy++
  changeBusy(sim, state, 1)
  state.totalStarted++
  state.totalWait += sim.now - sim.calls.arrivedAt[call]
  sim.calls.server[call] = instance
  sim.calls.phase[call] = Phase.Working
  const mean = msToMicros(config.serviceTimeMs)
  const work = config.spread === 'natural' ? sim.random.exponential(index, mean) : mean
  sim.scheduleCall(work + state.extraLatency, EventType.WorkDone, call)
}

/** The service's own work is over. Now it calls everything it is connected to, one after another. */
export function onServiceDone(sim: Simulation, index: number, call: number): void {
  const outgoing = sim.topology.outgoing[index]
  const step = sim.calls.step[call]
  if (step >= outgoing.length) return finishWork(sim, index, call, Reason.None)
  sim.calls.phase[call] = Phase.Calling
  startCall(sim, outgoing[step], call)
}

export function onServiceResult(sim: Simulation, index: number, call: number, reason: number): void {
  if (reason !== Reason.None) return finishWork(sim, index, call, reason)
  sim.calls.step[call]++
  onServiceDone(sim, index, call)
}

function finishWork(sim: Simulation, index: number, call: number, reason: number): void {
  const state = stateOf(sim, index)
  const server = state.servers[sim.calls.server[call]]
  server.busy--
  changeBusy(sim, state, -1)
  if (server.state === ServerState.Draining && server.busy === 0) server.state = ServerState.Off
  respond(sim, call, reason)
  startWaiting(sim, index)
}

/** Fills free slots from the waiting line. */
export function startWaiting(sim: Simulation, index: number): void {
  const state = stateOf(sim, index)
  while (lineLength(state.line) > 0) {
    const instance = leastBusyInstance(state, configOf(sim, index).concurrency)
    if (instance < 0) return
    startWork(sim, index, leaveLine(state.line), instance)
  }
}

// --- Instances that die, start and stop --------------------------------------

/** Ends an instance and everything it was working on. Callers see a reset connection. */
export function killInstance(sim: Simulation, index: number, instance: number): void {
  const state = stateOf(sim, index)
  const server = state.servers[instance]
  const { calls } = sim
  changeBusy(sim, state, -server.busy)
  server.busy = 0
  server.state = ServerState.Dead
  for (let call = 0; call < calls.rowLimit; call++) {
    const isHere = calls.node[call] === index && calls.server[call] === instance
    if (isHere && (calls.phase[call] === Phase.Working || calls.phase[call] === Phase.Calling)) {
      respond(sim, call, Reason.Reset)
    }
  }
  if (countReady(state) === 0) refuseWaiting(sim, index)
}

export function refuseWaiting(sim: Simulation, index: number): void {
  const state = stateOf(sim, index)
  for (let call = leaveLine(state.line); call >= 0; call = leaveLine(state.line)) respond(sim, call, Reason.Refused)
}

export function reviveInstance(sim: Simulation, index: number, instance: number): void {
  stateOf(sim, index).servers[instance].state = ServerState.Ready
  startWaiting(sim, index)
}

/** Once a second, compares how busy the instances were with the target. */
export function autoscale(sim: Simulation, index: number): void {
  const state = stateOf(sim, index)
  const config = configOf(sim, index)
  sim.events.push(sim.now + secondsToMicros(1), EventType.Autoscale, index, 0)
  changeBusy(sim, state, 0)
  const averageBusy = (state.busyArea - state.areaAtLastCheck) / secondsToMicros(1)
  state.areaAtLastCheck = state.busyArea
  if (state.down) return

  const ready = countReady(state)
  const starting = state.servers.filter((server) => server.state === ServerState.Starting).length
  const needed = Math.ceil(averageBusy / (config.concurrency * config.targetUtilisation))
  const wanted = Math.min(Math.max(needed, config.instances), Math.max(config.maxInstances, config.instances))
  const cooledDown = sim.now - state.lastScaledAt >= secondsToMicros(config.cooldownSeconds)
  if (wanted !== state.wanted && cooledDown) {
    // Grow straight to the needed size, but shrink one at a time.
    state.wanted = wanted > state.wanted ? wanted : state.wanted - 1
    state.lastScaledAt = sim.now
    sim.record({ type: 'scaled', target: sim.topology.nodes[index].id, value: state.wanted })
  }
  for (let i = ready + starting; i < state.wanted; i++) startInstance(sim, index)
  if (starting === 0 && ready > state.wanted) drainInstance(state)
}

function startInstance(sim: Simulation, index: number): void {
  const state = stateOf(sim, index)
  let instance = state.servers.findIndex((server) => server.state === ServerState.Off || server.state === ServerState.Dead)
  if (instance < 0) instance = state.servers.push({ state: ServerState.Off, busy: 0 }) - 1
  state.servers[instance].state = ServerState.Starting
  sim.events.push(sim.now + secondsToMicros(configOf(sim, index).startupSeconds), EventType.InstanceReady, index, instance)
}

export function onInstanceReady(sim: Simulation, index: number, instance: number): void {
  if (stateOf(sim, index).servers[instance].state !== ServerState.Starting) return
  reviveInstance(sim, index, instance)
}

/** Takes the last ready instance out of use. It finishes its current requests first. */
function drainInstance(state: ServiceState): void {
  for (let i = state.servers.length - 1; i >= 0; i--) {
    const server = state.servers[i]
    if (server.state !== ServerState.Ready) continue
    server.state = server.busy === 0 ? ServerState.Off : ServerState.Draining
    return
  }
}
