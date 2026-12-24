import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { DesignSnapshot, FaultEvent } from '../src'
import { Runner, secondsToMicros, Simulation } from '../src'
import { anyRun, everything, manyFaults } from './designs'
import { GOLDEN_HASH, goldenHash } from './golden'

function start(design: DesignSnapshot, seed: number, faults: FaultEvent[] = []): Simulation {
  const simulation = new Simulation()
  simulation.init(design, seed, faults)
  return simulation
}
const END = secondsToMicros(10)

describe('identical input gives an identical run', () => {
  it('for random designs, also when nodes are listed in another order and time moves in other steps', () => {
    fc.assert(fc.property(anyRun, fc.integer({ min: 1, max: END }), ({ design, faults, seed }, step) => {
      const once = start(design, seed, faults)
      const frames = once.runUntil(END)
      const shuffled = { nodes: [...design.nodes].reverse(), edges: [...design.edges].reverse() }
      const inSteps = start(shuffled, seed, [...faults].reverse())
      inSteps.runUntil(step)
      inSteps.runUntil(END)
      expect(inSteps.hash()).toBe(once.hash())
      expect(frames.frameCount).toBe(100)
    }), { numRuns: 60 })
  })

  it('and a different seed gives a different one', () => {
    const [a, b] = [1, 2].map((seed) => {
      const simulation = start(everything, seed)
      simulation.runUntil(END)
      return simulation.hash()
    })
    expect(a).not.toBe(b)
  })

  it('matches the hash that every browser must also produce', () => {
    expect(goldenHash()).toBe(GOLDEN_HASH)
  })
})

describe('snapshots', () => {
  it('run to T equals run to T/2, snapshot, restore, run to T', () => {
    fc.assert(fc.property(anyRun, fc.integer({ min: 0, max: END }), ({ design, faults, seed }, middle) => {
      const straight = start(design, seed, faults)
      straight.runUntil(END)
      const first = start(design, seed, faults)
      first.runUntil(middle)
      const saved = first.snapshot()
      const hashAtMiddle = first.hash()
      first.runUntil(END)
      const second = start(design, seed, faults)
      second.restore(saved)
      expect(second.hash()).toBe(hashAtMiddle)
      second.runUntil(END)
      expect(second.hash()).toBe(straight.hash())
      expect(first.hash()).toBe(straight.hash())
    }), { numRuns: 60 })
  })
})

describe('late faults', () => {
  it('give the same hash as faults known from the start, in any order of arrival', () => {
    fc.assert(fc.property(anyRun, fc.array(fc.nat({ max: 1000 }), { minLength: 12, maxLength: 12 }), ({ design, faults, seed }, random) => {
      const known = new Runner(design, seed, faults)
      known.runUntil(END)
      const late = new Runner(design, seed)
      const order = faults.map((fault, i) => ({ fault, key: random[i] })).sort((a, b) => a.key - b.key)
      for (const [i, { fault }] of order.entries()) {
        late.runUntil(Math.max(late.now, Math.round((random[6 + i] / 1000) * END)))
        late.addFault(fault)
      }
      late.runUntil(END)
      expect(late.hash()).toBe(known.hash())
    }), { numRuns: 60 })
  })

  it('are refused by the bare simulation, which cannot go back', () => {
    const simulation = start(everything, 1)
    simulation.runUntil(END)
    expect(() => simulation.addFault(manyFaults[0])).toThrow(/past/)
  })
})

describe('time travel', () => {
  it('always finds the same state at the same moment', () => {
    const runner = new Runner(everything, 3, manyFaults)
    runner.runUntil(secondsToMicros(25))
    const moments = [20, 3.21, 12, 12.0001, 0, 7.5, 24.9, 3.21].map(secondsToMicros)
    for (const moment of moments) {
      runner.seek(moment)
      const direct = start(everything, 3, manyFaults)
      direct.runUntil(moment)
      expect(runner.hash()).toBe(direct.hash())
    }
  })

  it('keeps a limited number of snapshots', () => {
    const quiet = { nodes: everything.nodes.slice(3, 4), edges: [] }
    const runner = new Runner(quiet, 1)
    runner.runUntil(secondsToMicros(3600))
    expect(runner.snapshotCount).toBeLessThanOrEqual(48)
    expect(runner.snapshotCount).toBeGreaterThan(20)
  })
})
