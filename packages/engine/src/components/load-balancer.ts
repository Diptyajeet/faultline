import { Phase } from '../call-table'
import { respond, startCall } from '../connection'
import type { Simulation } from '../simulation'
import { EventType } from '../simulation'
import { ServerState } from '../state'
import type { LoadBalancerState } from '../state'
import { secondsToMicros } from '../time'
import { Reason } from '../types'
import type { LoadBalancerConfig } from '../types'

export function arriveAtLoadBalancer(sim: Simulation, index: number, call: number): void {
  const edge = chooseEdge(sim, index)
  if (edge < 0) return respond(sim, call, Reason.NoRoute)
  sim.calls.phase[call] = Phase.Calling
  startCall(sim, edge, call)
}

export function onLoadBalancerResult(sim: Simulation, call: number, reason: number): void {
  respond(sim, call, reason)
}

/** Picks a target among those that look healthy. Returns -1 when there is none. */
export function chooseEdge(sim: Simulation, index: number): number {
  const state = sim.nodes[index] as LoadBalancerState
  const config = sim.topology.nodes[index].config as LoadBalancerConfig
  const outgoing = sim.topology.outgoing[index]
  let healthy = 0
  for (const edge of outgoing) if (sim.edges[edge].looksHealthy) healthy++
  if (healthy === 0) return -1

  if (config.strategy === 'random') {
    let skip = sim.random.below(index, healthy)
    for (const edge of outgoing) if (sim.edges[edge].looksHealthy && skip-- === 0) return edge
  }
  // Both other strategies walk round the targets, so ties are shared fairly.
  let best = -1
  for (let i = 1; i <= outgoing.length; i++) {
    const position = (state.nextEdge + i) % outgoing.length
    const edge = outgoing[position]
    if (!sim.edges[edge].looksHealthy) continue
    if (best < 0 || sim.edges[edge].outstanding < sim.edges[outgoing[best]].outstanding) best = position
    if (config.strategy === 'roundRobin') break
  }
  state.nextEdge = best
  return outgoing[best]
}

/** Between two checks the balancer keeps sending traffic to a target that has just died. */
export function checkHealth(sim: Simulation, index: number): void {
  const config = sim.topology.nodes[index].config as LoadBalancerConfig
  for (const edge of sim.topology.outgoing[index]) {
    sim.edges[edge].looksHealthy = !sim.edges[edge].cut && answersHealthCheck(sim, sim.topology.edgeTo[edge])
  }
  sim.events.push(sim.now + secondsToMicros(config.healthCheckSeconds), EventType.HealthCheck, index, 0)
}

function answersHealthCheck(sim: Simulation, index: number): boolean {
  const node = sim.nodes[index]
  if (node.down) return false
  if (node.kind === 'service') {
    return node.servers.some((server) => server.state === ServerState.Ready)
  }
  return node.kind !== 'database' || node.servers[node.primary].state === ServerState.Ready
}
