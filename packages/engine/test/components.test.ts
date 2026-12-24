import { describe, expect, it } from 'vitest'
import type { DesignSnapshot, EdgeConfig, FaultEvent, SimEvent } from '../src'
import { BreakerState, makeEdge, makeNode, NODE_COLUMNS, NodeColumn, NodeStatus, secondsToMicros, Simulation, SYSTEM_COLUMNS } from '../src'
import type { DatabaseState, QueueState, ServiceState } from '../src/state'

function run(design: DesignSnapshot, seconds: number, faults: FaultEvent[] = [], seed = 1) {
  const simulation = new Simulation()
  simulation.init(design, seed, faults)
  const batch = simulation.runUntil(secondsToMicros(seconds))
  const column = (id: string, which: number): number[] => {
    const at = SYSTEM_COLUMNS + simulation.layout.nodeIds.indexOf(id) * NODE_COLUMNS + which
    return Array.from({ length: batch.frameCount }, (_, i) => batch.data[i * batch.stride + at])
  }
  const total = (id: string, which: number, from = 0): number =>
    column(id, which).slice(from * 10).reduce((sum, value) => sum + value, 0)
  const state = <T>(id: string): T => simulation.nodes[simulation.layout.nodeIds.indexOf(id)] as T
  const times = (test: (event: SimEvent) => boolean): number[] => batch.events.filter(test).map((event) => event.time / 1e6)
  return { simulation, totals: simulation.totals(), events: batch.events, column, total, state, times }
}
const fault = (type: FaultEvent['type'], target: string, at: number, params: FaultEvent['params'] = {}): FaultEvent =>
  ({ id: `${type}-${target}-${at}`, type, target, atSimTime: secondsToMicros(at), params })

const pair = (service: Parameters<typeof makeNode<'service'>>[2], edge: Partial<EdgeConfig> = {}, rate = 100): DesignSnapshot => ({
  nodes: [makeNode('users', 'source', { requestsPerSecond: rate }), makeNode('api', 'service', service)],
  edges: [makeEdge('users', 'api', edge)],
})

describe('traffic source', () => {
  it('reaches the chosen rate and read share', () => {
    const { totals } = run(pair({}), 100)
    expect(totals.created / 100).toBeCloseTo(100, -1)
  })
  it.each([['ramp', 0, 9, 2], ['spike', 0, 5, 4], ['wave', 0, 5, 2.5]] as const)('follows the %s pattern', (pattern, low, high, ratio) => {
    const { column } = run({
      nodes: [makeNode('users', 'source', { requestsPerSecond: 200, pattern, peakMultiplier: 5, periodSeconds: 10 }), makeNode('api', 'service', { instances: 20 })],
      edges: [makeEdge('users', 'api')],
    }, 10)
    const arrivals = column('users', NodeColumn.Arrivals)
    const second = (at: number): number => arrivals.slice(at * 10, at * 10 + 10).reduce((a, b) => a + b, 0)
    expect(second(high) / second(low)).toBeGreaterThan(ratio)
  })
})

describe('service', () => {
  it('takes service time plus travel time when it is not busy', () => {
    const { totals } = run(pair({ spread: 'fixed', serviceTimeMs: 20, instances: 10 }, { latencyMs: 5 }), 20)
    expect(totals.p50Ms).toBeGreaterThanOrEqual(30)
    expect(totals.p50Ms).toBeLessThan(32)
    expect(totals.failed).toBe(0)
  })
  it('refuses requests when the waiting line is full', () => {
    const { totals, state } = run(pair({ instances: 1, concurrency: 1, serviceTimeMs: 100, queueLimit: 5 }), 20)
    expect(totals.failed).toBeGreaterThan(totals.completed * 5)
    expect(state<ServiceState>('api').line.calls.length).toBeLessThanOrEqual(70)
  })
  it('keeps working on requests whose caller has given up', () => {
    const { totals, total } = run(pair({ instances: 1, concurrency: 1, serviceTimeMs: 20, spread: 'fixed', queueLimit: 0 }, { timeoutMs: 100 }), 30)
    expect(total('api', NodeColumn.Completed, 5)).toBeGreaterThan(1200)
    // Nearly all of that work is wasted.
    expect(totals.completed).toBeLessThan(150)
  })
  it('loses its running requests when an instance dies', () => {
    const { totals, column } = run(pair({ instances: 2, serviceTimeMs: 100, concurrency: 20 }), 10, [fault('killInstance', 'api', 5)])
    expect(totals.failed).toBeGreaterThan(0)
    expect(totals.failed).toBeLessThan(20)
    expect(column('api', NodeColumn.Alive).at(-1)).toBe(1)
  })
  it('scales up after the startup delay, and down again', () => {
    const design = pair({ instances: 1, concurrency: 10, serviceTimeMs: 50, queueLimit: 0, autoscale: true, maxInstances: 6, startupSeconds: 4, cooldownSeconds: 5 }, { timeoutMs: 0 })
    const { column, times } = run(design, 120, [fault('trafficSpike', 'users', 10, { multiplier: 5, durationMs: 40_000 })])
    const alive = column('api', NodeColumn.Alive)
    const [firstScale] = times((event) => event.type === 'scaled')
    expect(firstScale).toBeGreaterThanOrEqual(10)
    expect(alive[Math.floor(firstScale * 10) + 35]).toBe(1)
    expect(Math.max(...alive)).toBeGreaterThanOrEqual(4)
    expect(alive.at(-1)).toBeLessThanOrEqual(2)
  })
})

describe('retries', () => {
  const overloaded = (retries: number) => pair({ instances: 1, concurrency: 4, serviceTimeMs: 40, queueLimit: 0 }, { timeoutMs: 300, retries, backoffMs: 10 }, 90)
  it('turn a small overload into a storm', () => {
    const without = run(overloaded(0), 60, [fault('addLatency', 'api', 10, { extraMs: 100, durationMs: 5000 })])
    const storm = run(overloaded(3), 60, [fault('addLatency', 'api', 10, { extraMs: 100, durationMs: 5000 })])
    expect(storm.total('api', NodeColumn.Arrivals)).toBeGreaterThan(without.total('api', NodeColumn.Arrivals) * 2)
  })
  it('hide occasional packet loss', () => {
    const lossy = (retries: number) => run(pair({ instances: 5 }, { packetLoss: 0.05, retries, timeoutMs: 200 }), 60).totals
    expect(lossy(0).failed / lossy(0).created).toBeGreaterThan(0.07)
    expect(lossy(3).failed / lossy(3).created).toBeLessThan(0.002)
  })
})

describe('circuit breaker', () => {
  it('opens, tests the target while half-open, and closes after recovery', () => {
    const { events, total } = run(pair({}, { breaker: true, breakerOpenSeconds: 2 }), 30, [fault('killComponent', 'api', 5, { durationMs: 9000 })])
    const states = events.filter((event) => event.type === 'breaker').map((event) => event.value)
    expect(states.slice(0, 3)).toEqual([BreakerState.Open, BreakerState.HalfOpen, BreakerState.Open])
    expect(states.slice(-2)).toEqual([BreakerState.HalfOpen, BreakerState.Closed])
    // While open, almost nothing reaches the dead service.
    expect(total('api', NodeColumn.Failed)).toBeLessThan(60)
  })
})

describe('load balancer', () => {
  const balanced = (strategy: 'roundRobin' | 'leastConnections' | 'random', slowMs = 10): DesignSnapshot => ({
    nodes: [makeNode('users', 'source', { requestsPerSecond: 300 }), makeNode('lb', 'loadBalancer', { strategy }),
      makeNode('a', 'service', { serviceTimeMs: 10 }), makeNode('b', 'service', { serviceTimeMs: slowMs })],
    edges: [makeEdge('users', 'lb'), makeEdge('lb', 'a'), makeEdge('lb', 'b')],
  })
  it('shares traffic evenly in turn', () => {
    const { total } = run(balanced('roundRobin'), 20)
    expect(Math.abs(total('a', NodeColumn.Arrivals) - total('b', NodeColumn.Arrivals))).toBeLessThanOrEqual(2)
  })
  it('sends less to a slow target with least connections', () => {
    const { total } = run(balanced('leastConnections', 60), 20)
    expect(total('a', NodeColumn.Arrivals)).toBeGreaterThan(total('b', NodeColumn.Arrivals) * 2)
  })
  it('stops using a dead target after a health check', () => {
    const { total, totals } = run(balanced('random'), 30, [fault('killComponent', 'b', 10.5)])
    expect(totals.failed).toBeGreaterThan(20)
    expect(total('b', NodeColumn.Failed, 13)).toBe(0)
  })
})

describe('database', () => {
  const stored = (config: Parameters<typeof makeNode<'database'>>[2], readShare = 0.5): DesignSnapshot => ({
    nodes: [makeNode('users', 'source', { requestsPerSecond: 200, readShare }), makeNode('db', 'database', config)],
    edges: [makeEdge('users', 'db')],
  })
  it('fails over to a replica after the failover time', () => {
    const { times, state, column, totals } = run(stored({ replicas: 1, failoverSeconds: 3 }), 30, [fault('killInstance', 'db', 10)])
    expect(times((event) => event.type === 'failoverStarted')).toEqual([10])
    expect(times((event) => event.type === 'failoverFinished')).toEqual([13])
    expect(state<DatabaseState>('db').primary).toBe(1)
    // Only writes fail, and only while there is no primary.
    expect(totals.failed).toBeGreaterThan(200)
    expect(totals.failed).toBeLessThan(400)
    expect(column('db', NodeColumn.Status).at(-1)).toBe(NodeStatus.Healthy)
  })
  it('stays dead without a replica', () => {
    const { column } = run(stored({}), 20, [fault('killInstance', 'db', 10)])
    expect(column('db', NodeColumn.Status).at(-1)).toBe(NodeStatus.Down)
  })
  it('returns stale reads only from replicas that lag', () => {
    expect(run(stored({ replicas: 1, replicationLagMs: 500 }), 20).totals.staleReads).toBeGreaterThan(20)
    expect(run(stored({ replicas: 1, replicationLagMs: 0 }), 20).totals.staleReads).toBe(0)
    expect(run(stored({ replicas: 0, replicationLagMs: 500 }), 20).totals.staleReads).toBe(0)
  })
})

describe('cache', () => {
  const cached = (config: Parameters<typeof makeNode<'cache'>>[2]): DesignSnapshot => ({
    nodes: [makeNode('users', 'source', { requestsPerSecond: 500, readShare: 1 }), makeNode('cache', 'cache', config), makeNode('db', 'database')],
    edges: [makeEdge('users', 'cache'), makeEdge('cache', 'db')],
  })
  const hits = (config: Parameters<typeof makeNode<'cache'>>[2]): number => {
    const { total } = run(cached(config), 30)
    return total('cache', NodeColumn.Special, 10) / total('cache', NodeColumn.Arrivals, 10)
  }
  it('hits at the chosen rate', () => expect(hits({ hitRate: 0.7 })).toBeCloseTo(0.7, 1))
  it('hits more often with more capacity', () => {
    const small = hits({ mode: 'capacity', capacity: 20 })
    const large = hits({ mode: 'capacity', capacity: 800 })
    expect(small).toBeGreaterThan(0.1)
    expect(large).toBeGreaterThan(small + 0.2)
  })
  it('sends a rush to the database after a flush', () => {
    const { column } = run(cached({ hitRate: 0.95, expirySeconds: 10 }), 20, [fault('cacheFlush', 'cache', 10)])
    const arrivals = column('db', NodeColumn.Arrivals)
    const during = (from: number): number => arrivals.slice(from * 10, from * 10 + 10).reduce((a, b) => a + b, 0)
    expect(during(10)).toBeGreaterThan(during(8) * 5)
  })
  it('is bypassed or fails when it is down, as configured', () => {
    const down = [fault('killComponent', 'cache', 5)]
    expect(run(cached({ whenDown: 'bypass' }), 15, down).totals.failed).toBe(0)
    expect(run(cached({ whenDown: 'fail' }), 15, down).totals.failed).toBeGreaterThan(3000)
  })
})

describe('queue', () => {
  const queued = (config: Parameters<typeof makeNode<'queue'>>[2], rate = 100): DesignSnapshot => ({
    nodes: [makeNode('users', 'source', { requestsPerSecond: rate }), makeNode('jobs', 'queue', config), makeNode('worker', 'service', { serviceTimeMs: 50, instances: 1, concurrency: 20 })],
    edges: [makeEdge('users', 'jobs'), makeEdge('jobs', 'worker')],
  })
  it('absorbs a spike without failing requests', () => {
    const { totals, column } = run(queued({ consumers: 20 }), 60, [fault('trafficSpike', 'users', 10, { multiplier: 8, durationMs: 5000 })])
    expect(totals.failed).toBe(0)
    expect(Math.max(...column('jobs', NodeColumn.QueueDepth))).toBeGreaterThan(1000)
    expect(column('jobs', NodeColumn.QueueDepth).at(-1)).toBeLessThan(50)
  })
  it('refuses messages when it is full', () => expect(run(queued({ capacity: 10, consumers: 1 }), 10).totals.failed).toBeGreaterThan(500))
  it('gives up on a message after the retry limit', () => {
    const { state } = run(queued({ retryLimit: 1, redeliverySeconds: 0.5 }), 20, [fault('killComponent', 'worker', 5)])
    expect(state<QueueState>('jobs').deadLetters).toBeGreaterThan(500)
  })
})

describe('external API', () => {
  const api = (config: Parameters<typeof makeNode<'externalApi'>>[2]) => run({
    nodes: [makeNode('users', 'source', { requestsPerSecond: 200 }), makeNode('pay', 'externalApi', config)],
    edges: [makeEdge('users', 'pay')],
  }, 30).totals
  it('fails at its error rate', () => {
    const totals = api({ errorRate: 0.2 })
    expect(totals.failed / totals.created).toBeCloseTo(0.2, 1)
  })
  it('refuses calls above the rate limit', () => expect(api({ errorRate: 0, rateLimit: 50 }).completed / 30).toBeCloseTo(51.5, -1))
})

describe('connection faults', () => {
  it('a cut connection makes callers wait for the timeout, and ends by itself', () => {
    const { totals, column } = run(pair({}, { timeoutMs: 400 }), 20, [fault('cutConnection', 'users-api', 5, { durationMs: 4000 })])
    expect(totals.failed).toBeGreaterThan(300)
    expect(totals.failed).toBeLessThan(500)
    expect(column('users', NodeColumn.Status).at(-1)).toBe(NodeStatus.Healthy)
  })
  it('healing ends a lasting fault', () => {
    const { column } = run(pair({}), 20, [fault('killComponent', 'api', 5), fault('heal', 'api', 8)])
    const status = column('api', NodeColumn.Status)
    expect(status[60]).toBe(NodeStatus.Down)
    expect(status.slice(80)).toContain(NodeStatus.Recovering)
    expect(status.at(-1)).toBe(NodeStatus.Healthy)
  })
})
