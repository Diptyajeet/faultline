import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { EventQueue } from '../src/event-queue'
import { bucketOf, bucketTop, createHistogram, percentile } from '../src/histogram'
import { ln, wave } from '../src/math'
import { RandomStreams } from '../src/random'

describe('event queue', () => {
  it('returns events by time, and by insertion order for equal times', () => {
    fc.assert(fc.property(fc.array(fc.nat({ max: 50 }), { maxLength: 3000 }), (times) => {
      const queue = new EventQueue()
      times.forEach((time, i) => queue.push(time, 0, i, 0))
      const expected = times.map((time, i) => ({ time, i })).sort((x, y) => x.time - y.time || x.i - y.i)
      for (const { time, i } of expected) {
        queue.pop()
        expect([queue.current.time, queue.current.a]).toEqual([time, i])
      }
      expect(queue.nextTime()).toBe(Infinity)
    }), { numRuns: 30 })
  })

  it('continues the same way after a snapshot', () => {
    const queue = new EventQueue()
    for (let i = 0; i < 2000; i++) queue.push((i * 7919) % 1000, 1, i, 0)
    for (let i = 0; i < 500; i++) queue.pop()
    const copy = new EventQueue()
    copy.restore(queue.snapshot())
    for (const each of [queue, copy]) each.push(500, 2, -1, 0)
    while (queue.length > 0) {
      queue.pop()
      copy.pop()
      expect(copy.current).toEqual(queue.current)
    }
  })
})

describe('random streams', () => {
  it('matches the reference xoshiro128** output', () => {
    const random = new RandomStreams(1, ['x'])
    random.restore(Uint32Array.of(1, 2, 3, 4))
    // First outputs for state {1, 2, 3, 4}: rotl(2 * 5, 7) * 9 = 11520, then 0.
    expect([random.next(0), random.next(0)]).toEqual([11520, 0])
  })

  it('gives a component the same rolls whatever else is in the design', () => {
    const alone = new RandomStreams(42, ['db'])
    const together = new RandomStreams(42, ['cache', 'db'])
    for (let i = 0; i < 100; i++) {
      together.next(0)
      expect(together.next(1)).toBe(alone.next(0))
    }
  })

  it('is even and has the right exponential mean', () => {
    const random = new RandomStreams(7, ['a'])
    const count = 200_000
    let sum = 0
    let waits = 0
    for (let i = 0; i < count; i++) {
      sum += random.fraction(0)
      waits += random.exponential(0, 10_000)
    }
    expect(sum / count).toBeCloseTo(0.5, 2)
    expect(waits / count / 10_000).toBeCloseTo(1, 1.7)
  })
})

describe('own mathematics', () => {
  it('agrees with Math.log', () => {
    for (let i = 1; i <= 10_000; i++) expect(ln(i / 10_000)).toBeCloseTo(Math.log(i / 10_000), 8)
    expect(ln(1 / 4294967296)).toBeCloseTo(Math.log(1 / 4294967296), 8)
  })
  it('makes a wave from 0 to 1 and back', () => {
    expect([wave(0), wave(0.25), wave(0.5), wave(0.75), wave(1)]).toEqual([0, 0.5, 1, 0.5, 0])
  })
})

describe('histogram', () => {
  it('puts every value in a bucket that ends at most 6.25% above it', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 2 ** 32 - 1 }), (value) => {
      const top = bucketTop(bucketOf(value))
      expect(top).toBeGreaterThanOrEqual(value)
      expect(top).toBeLessThanOrEqual(value * 1.0625)
    }), { numRuns: 2000 })
  })
  it('finds percentiles', () => {
    const histogram = createHistogram()
    for (let i = 1; i <= 1000; i++) histogram[bucketOf(i * 100)]++
    expect(percentile(0.5, histogram) / 50_000).toBeCloseTo(1, 1)
    expect(percentile(0.99, histogram) / 99_000).toBeCloseTo(1, 1)
    expect(percentile(0.5, createHistogram())).toBe(0)
  })
})
