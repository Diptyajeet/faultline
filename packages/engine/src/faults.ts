import { flushCache } from './components/cache'
import { killPrimary, killServer, reviveServer } from './components/database'
import { deliverNext } from './components/queue'
import { killInstance, refuseWaiting, reviveInstance } from './components/service'
import { startSource } from './components/source'
import type { Simulation } from './simulation'
import { EventType } from './simulation'
import { ServerState } from './state'
import { msToMicros } from './time'
import type { FaultEvent } from './types'

/**
 * Lasting effects are not switched on and off one by one. Each target keeps the
 * list of its active faults, and its condition is worked out from that list. So
 * two overlapping faults on one connection cannot leave it half broken.
 */
export function applyFault(sim: Simulation, position: number): void {
  const fault = sim.faults[position]
  const node = sim.topology.nodeIndex.get(fault.target)
  const edge = sim.topology.edgeIndex.get(fault.target)
  if (node === undefined && edge === undefined) return
  sim.record({ type: 'fault', target: fault.target, value: 0, faultType: fault.type, faultId: fault.id })

  if (fault.type === 'heal') {
    if (node !== undefined) healNode(sim, node)
    else if (edge !== undefined) {
      sim.edges[edge].activeFaults = []
      updateEdge(sim, edge)
    }
    return
  }
  if (fault.type === 'cacheFlush') {
    if (node !== undefined && sim.nodes[node].kind === 'cache') flushCache(sim, node)
    return
  }
  if (node !== undefined) {
    sim.nodes[node].activeFaults.push(position)
    if (fault.type === 'killInstance') killOne(sim, node)
    updateNode(sim, node)
  } else if (edge !== undefined) {
    sim.edges[edge].activeFaults.push(position)
    updateEdge(sim, edge)
  }
  const { durationMs } = fault.params
  if (durationMs !== undefined) sim.events.push(sim.now + msToMicros(durationMs), EventType.FaultEnd, position, 0)
}

export function endFault(sim: Simulation, position: number): void {
  const fault = sim.faults[position]
  const node = sim.topology.nodeIndex.get(fault.target)
  const edge = sim.topology.edgeIndex.get(fault.target)
  const target = node !== undefined ? sim.nodes[node] : sim.edges[edge!]
  // It may have been healed already.
  if (!target.activeFaults.includes(position)) return
  target.activeFaults = target.activeFaults.filter((active) => active !== position)
  if (node !== undefined) {
    if (fault.type === 'killInstance') reviveOne(sim, node)
    updateNode(sim, node)
  } else updateEdge(sim, edge!)
  sim.record({ type: 'faultEnded', target: fault.target, value: 0, faultType: fault.type, faultId: fault.id })
}

function healNode(sim: Simulation, index: number): void {
  sim.nodes[index].activeFaults = []
  updateNode(sim, index)
  while (reviveOne(sim, index)) {
    // Bring back one server at a time until none is dead.
  }
}

/** Works out the condition of a component from its active faults. */
function updateNode(sim: Simulation, index: number): void {
  const state = sim.nodes[index]
  const active = state.activeFaults.map((position) => sim.faults[position])
  const wasDown = state.down
  const hasInstances = state.kind === 'service' || state.kind === 'database'
  state.down = active.some((fault) => fault.type === 'killComponent' || (fault.type === 'killInstance' && !hasInstances))
  state.extraLatency = msToMicros(sum(active, 'addLatency', (fault) => fault.params.extraMs ?? 200))
  if (state.down && !wasDown) stopEverything(sim, index)
  if (!state.down && wasDown) startEverything(sim, index)
  if (state.kind === 'source') {
    let multiplier = 1
    for (const fault of active) if (fault.type === 'trafficSpike') multiplier *= fault.params.multiplier ?? 10
    if (multiplier !== state.multiplier) {
      state.multiplier = multiplier
      startSource(sim, index)
    }
  }
}

function updateEdge(sim: Simulation, index: number): void {
  const state = sim.edges[index]
  const active = state.activeFaults.map((position) => sim.faults[position])
  state.cut = active.some((fault) => fault.type === 'cutConnection')
  state.extraLatency = msToMicros(sum(active, 'addLatency', (fault) => fault.params.extraMs ?? 200))
  state.dropRate = active.reduce(
    (worst, fault) => (fault.type === 'dropPackets' ? Math.max(worst, fault.params.dropRate ?? 0.3) : worst), 0)
}

const sum = (faults: FaultEvent[], type: FaultEvent['type'], value: (fault: FaultEvent) => number): number =>
  faults.reduce((total, fault) => (fault.type === type ? total + value(fault) : total), 0)

function killOne(sim: Simulation, index: number): void {
  const state = sim.nodes[index]
  if (state.kind === 'database') killPrimary(sim, index)
  if (state.kind === 'service') {
    const instance = state.servers.findIndex((server) => server.state === ServerState.Ready)
    if (instance >= 0) killInstance(sim, index, instance)
  }
}

/** Returns whether there was a dead server to bring back. */
function reviveOne(sim: Simulation, index: number): boolean {
  const state = sim.nodes[index]
  if (state.kind !== 'service' && state.kind !== 'database') return false
  const dead = state.servers.findIndex((server) => server.state === ServerState.Dead)
  if (dead < 0) return false
  if (state.kind === 'service') reviveInstance(sim, index, dead)
  else reviveServer(sim, index, dead)
  return true
}

function stopEverything(sim: Simulation, index: number): void {
  const state = sim.nodes[index]
  if (state.kind === 'cache') return flushCache(sim, index)
  if (state.kind !== 'service' && state.kind !== 'database') return
  state.servers.forEach((server, i) => {
    if (server.state === ServerState.Off || server.state === ServerState.Dead) return
    if (state.kind === 'service') killInstance(sim, index, i)
    else killServer(sim, index, i)
  })
  if (state.kind === 'service') refuseWaiting(sim, index)
}

function startEverything(sim: Simulation, index: number): void {
  const state = sim.nodes[index]
  if (state.kind === 'queue') return deliverNext(sim, index)
  if (state.kind === 'cache') return flushCache(sim, index)
  while (reviveOne(sim, index)) {
    // Bring back one server at a time until none is dead.
  }
}
