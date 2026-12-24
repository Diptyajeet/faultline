import { describe, expect, it } from 'vitest'
import { measure, waitRatio } from './queueing'

describe('M/M/4', () => {
  it('waits as long as the Erlang C formula says at 75% load, within 4%', () => {
    expect(Math.abs(waitRatio(3000, 4) - 1)).toBeLessThan(0.04)
  })
})

describe("Little's law: number present = arrival rate x time spent", () => {
  it('holds for busy slots, and for the waiting line within 4%', () => {
    const run = measure(80, 1, 10, 6000, 5)
    expect(run.averageBusy / (run.throughput * 0.01)).toBeCloseTo(1, 1.5)
    expect(Math.abs(run.averageDepth / (run.throughput * run.waitSeconds) - 1)).toBeLessThan(0.04)
  })
})
