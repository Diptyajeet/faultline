import { Phase } from '../call-table'
import { respond } from '../connection'
import { changeBusy } from '../metrics'
import type { Simulation } from '../simulation'
import { EventType } from '../simulation'
import { ServerState } from '../state'
import type { DatabaseState } from '../state'
import { msToMicros, secondsToMicros } from '../time'
import { Reason } from '../types'
import type { DatabaseConfig } from '../types'
import { joinLine, leaveLine, lineLength } from '../waiting-line'

/**
 * One primary server takes all writes. Replicas share the reads and receive
 * writes a little later, so a read may return an old value. When the primary
 * dies, a replica takes over after the failover time.
 */

const configOf = (sim: Simulation, index: number): DatabaseConfig => sim.topology.nodes[index].config as DatabaseConfig
const stateOf = (sim: Simulation, index: number): DatabaseState => sim.nodes[index] as DatabaseState

export function arriveAtDatabase(sim: Simulation, index: number, call: number): void {
  const state = stateOf(sim, index)
  const { connectionLimit, queueLimit } = configOf(sim, index)
  const server = sim.calls.isWrite[call] === 1 ? state.primary : chooseReader(state)
  if (server < 0 || state.servers[server].state !== ServerState.Ready) return respond(sim, call, Reason.Refused)
  sim.calls.server[call] = server
  if (state.servers[server].busy < connectionLimit) return startQuery(sim, index, call)
  if (queueLimit > 0 && lineLength(state.lines[server]) >= queueLimit) return respond(sim, call, Reason.QueueFull)
  sim.calls.phase[call] = Phase.Waiting
  joinLine(state.lines[server], call)
}

/** Replicas take turns. Without a working replica, the primary answers reads too. */
function chooseReader(state: DatabaseState): number {
  const count = state.servers.length
  for (let i = 1; i <= count; i++) {
    const server = (state.nextReplica + i) % count
    if (server === state.primary || state.servers[server].state !== ServerState.Ready) continue
    state.nextReplica = server
    return server
  }
  return state.primary
}

function startQuery(sim: Simulation, index: number, call: number): void {
  const state = stateOf(sim, index)
  const config = configOf(sim, index)
  state.servers[sim.calls.server[call]].busy++
  changeBusy(sim, state, 1)
  state.totalStarted++
  state.totalWait += sim.now - sim.calls.arrivedAt[call]
  sim.calls.phase[call] = Phase.Working
  const mean = msToMicros(sim.calls.isWrite[call] === 1 ? config.writeTimeMs : config.readTimeMs)
  const work = config.spread === 'natural' ? sim.random.exponential(index, mean) : mean
  sim.scheduleCall(work + state.extraLatency, EventType.WorkDone, call)
}

export function onDatabaseDone(sim: Simulation, index: number, call: number): void {
  const state = stateOf(sim, index)
  const config = configOf(sim, index)
  const server = sim.calls.server[call]
  const key = sim.calls.key[call]
  if (config.replicas > 0) {
    if (sim.calls.isWrite[call] === 1) state.lastWrite[key] = sim.now
    else if (server !== state.primary && sim.now - state.lastWrite[key] < msToMicros(config.replicationLagMs)) {
      state.frameSpecial++
      sim.metrics.staleReads++
    }
  }
  state.servers[server].busy--
  changeBusy(sim, state, -1)
  respond(sim, call, Reason.None)
  const next = leaveLine(state.lines[server])
  if (next >= 0) startQuery(sim, index, next)
}

export function killServer(sim: Simulation, index: number, server: number): void {
  const state = stateOf(sim, index)
  const { calls } = sim
  changeBusy(sim, state, -state.servers[server].busy)
  state.servers[server] = { state: ServerState.Dead, busy: 0 }
  for (let call = 0; call < calls.rowLimit; call++) {
    const isHere = calls.node[call] === index && calls.server[call] === server
    if (isHere && calls.phase[call] === Phase.Working) respond(sim, call, Reason.Reset)
  }
  const line = state.lines[server]
  for (let call = leaveLine(line); call >= 0; call = leaveLine(line)) respond(sim, call, Reason.Refused)
}

/** Kills the primary. A surviving replica takes over later. */
export function killPrimary(sim: Simulation, index: number): number {
  const state = stateOf(sim, index)
  const server = state.primary
  if (state.servers[server].state !== ServerState.Ready) return -1
  killServer(sim, index, server)
  if (findReplica(state) >= 0 && !state.failingOver) {
    state.failingOver = true
    sim.record({ type: 'failoverStarted', target: sim.topology.nodes[index].id, value: 0 })
    sim.events.push(sim.now + secondsToMicros(configOf(sim, index).failoverSeconds), EventType.FailoverDone, index, 0)
  }
  return server
}

export function finishFailover(sim: Simulation, index: number): void {
  const state = stateOf(sim, index)
  if (!state.failingOver) return
  state.failingOver = false
  // The old primary may have come back in the meantime, and then it simply continues.
  if (state.servers[state.primary].state === ServerState.Ready) return
  const replica = findReplica(state)
  if (replica < 0) return
  state.primary = replica
  sim.record({ type: 'failoverFinished', target: sim.topology.nodes[index].id, value: replica })
}

const findReplica = (state: DatabaseState): number =>
  state.servers.findIndex((server, i) => i !== state.primary && server.state === ServerState.Ready)

export function reviveServer(sim: Simulation, index: number, server: number): void {
  const state = stateOf(sim, index)
  state.servers[server].state = ServerState.Ready
  // With no failover running and a dead primary, the first server back takes the role.
  if (state.servers[state.primary].state !== ServerState.Ready && !state.failingOver) state.primary = server
}
