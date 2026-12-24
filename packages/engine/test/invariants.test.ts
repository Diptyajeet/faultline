import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { secondsToMicros, Simulation } from '../src'
import { Phase } from '../src/call-table'
import { lineLength } from '../src/waiting-line'
import { anyRun, everything, manyFaults } from './designs'

/** Counts the calls that exist and compares them with every counter the engine keeps. */
function checkBooks(simulation: Simulation): void {
  const { calls, nodes, edges, metrics, topology } = simulation
  const working = nodes.map(() => 0)
  const waiting = nodes.map(() => 0)
  const outstanding = edges.map(() => 0)
  let requests = 0
  for (let call = 0; call < calls.rowLimit; call++) {
    const node = calls.node[call]
    if (node < 0) continue
    const ownWork = calls.edge[call] < 0
    if (ownWork && nodes[node].kind === 'source') requests++
    if (!ownWork && calls.phase[call] === Phase.Waiting) waiting[node]++
    const usesSlot = nodes[node].kind === 'service' || nodes[node].kind === 'database'
    if (usesSlot && (calls.phase[call] === Phase.Working || calls.phase[call] === Phase.Calling)) working[node]++
  }
  // Conservation: every request ever made is finished or still exists.
  expect(metrics.created).toBe(metrics.completed + metrics.failed + requests)
  nodes.forEach((node, i) => {
    if (node.kind !== 'service' && node.kind !== 'database') return
    expect(node.busySlots).toBe(working[i])
    expect(node.servers.reduce((sum, server) => sum + server.busy, 0)).toBe(working[i])
    const lines = node.kind === 'service' ? [node.line] : node.lines
    expect(lines.reduce((sum, line) => sum + lineLength(line), 0)).toBe(waiting[i])
    const config = topology.nodes[i].config as { concurrency?: number; connectionLimit?: number }
    for (const server of node.servers) expect(server.busy).toBeLessThanOrEqual(config.concurrency ?? config.connectionLimit!)
  })
  edges.forEach((edge, i) => {
    expect(edge.outstanding).toBeGreaterThanOrEqual(outstanding[i])
  })
}

describe('requests are conserved', () => {
  it('in a design with every component and many faults', () => {
    const simulation = new Simulation()
    simulation.init(everything, 1, manyFaults)
    for (let second = 1; second <= 25; second++) {
      simulation.runUntil(secondsToMicros(second))
      checkBooks(simulation)
    }
    expect(simulation.totals().completed).toBeGreaterThan(5000)
  })

  it('in random designs with random faults', () => {
    fc.assert(fc.property(anyRun, ({ design, faults, seed }) => {
      const simulation = new Simulation()
      simulation.init(design, seed, faults)
      for (const second of [1, 3, 5, 10]) {
        simulation.runUntil(secondsToMicros(second))
        checkBooks(simulation)
      }
    }), { numRuns: 80 })
  })
})
