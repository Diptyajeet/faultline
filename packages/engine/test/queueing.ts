import { makeEdge, makeNode, NodeColumn, secondsToMicros, Simulation, SYSTEM_COLUMNS, NODE_COLUMNS } from '../src'


export function measure(arrivalRate: number, servers: number, serviceTimeMs: number, seconds: number, seed: number) {
  const simulation = new Simulation()
  simulation.init({
    nodes: [
      makeNode('source', 'source', { requestsPerSecond: arrivalRate }),
      makeNode('service', 'service', { instances: servers, concurrency: 1, serviceTimeMs, queueLimit: 0 }),
    ],
    edges: [makeEdge('source', 'service', { latencyMs: 0, timeoutMs: 0 })],
  }, seed)
  const batch = simulation.runUntil(secondsToMicros(seconds))
  const index = simulation.layout.nodeIds.indexOf('service')
  let depth = 0
  for (let i = 0; i < batch.frameCount; i++) {
    depth += batch.data[i * batch.stride + SYSTEM_COLUMNS + index * NODE_COLUMNS + NodeColumn.QueueDepth]
  }
  const state = simulation.nodes[index]
  return {
    waitSeconds: state.totalWait / state.totalStarted / 1e6,
    averageDepth: depth / batch.frameCount,
    averageBusy: state.busyArea / secondsToMicros(seconds),
    throughput: state.totalStarted / seconds,
  }
}

/** Erlang C: average wait in an M/M/c queue. */
export function expectedWait(arrivalRate: number, servers: number, serviceSeconds: number): number {
  const load = arrivalRate * serviceSeconds
  let term = 1
  let sum = 1
  for (let k = 1; k < servers; k++) sum += term *= load / k
  const last = (term * load) / servers / (1 - load / servers)
  return (last / (sum + last)) * (serviceSeconds / (servers - load))
}

/** Average measured wait divided by the wait from the formula. 1 is a perfect match. */
export function waitRatio(rate: number, servers: number): number {
  const runs = [1, 2].map((seed) => measure(rate, servers, 1, 600_000 / rate, seed))
  return runs.reduce((sum, run) => sum + run.waitSeconds, 0) / runs.length / expectedWait(rate, servers, 0.001)
}
