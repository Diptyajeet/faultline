import { describe, expect, it } from 'vitest'
import { waitRatio } from './queueing'

/**
 * With Poisson arrivals, exponential work and one shared line, a service is the
 * textbook M/M/c queue, whose average wait has an exact formula. The measured
 * wait must be within 4% of it.
 */
describe('M/M/1', () => {
  it.each([500, 700])('waits as long as the formula says at %i requests a second', (rate) => {
    expect(Math.abs(waitRatio(rate, 1) - 1)).toBeLessThan(0.04)
  })
})
