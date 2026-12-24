import { ln } from './math'

/**
 * xoshiro128** by Blackman and Vigna, with one independent stream for each
 * component and connection. Because a stream depends only on the seed and the
 * component's own id, adding a cache does not change the traffic source's rolls.
 */
export class RandomStreams {
  private words: Uint32Array

  constructor(seed: number, names: readonly string[]) {
    this.words = new Uint32Array(names.length * 4)
    names.forEach((name, stream) => {
      let mix = (hashName(name) ^ Math.imul(seed | 0, 0x9e3779b1)) >>> 0
      for (let i = 0; i < 4; i++) {
        // splitmix32 spreads one number over the four words of state.
        mix = (mix + 0x9e3779b9) >>> 0
        let z = mix
        z = Math.imul(z ^ (z >>> 16), 0x85ebca6b)
        z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35)
        this.words[stream * 4 + i] = z ^ (z >>> 16)
      }
      if (this.words.subarray(stream * 4, stream * 4 + 4).every((word) => word === 0)) this.words[stream * 4] = 1
    })
  }

  /** The next 32 random bits of a stream, as a number from 0 to 2^32 - 1. */
  next(stream: number): number {
    const w = this.words
    const i = stream * 4
    const s1 = w[i + 1]
    const product = Math.imul(s1, 5)
    const result = Math.imul((product << 7) | (product >>> 25), 9) >>> 0
    const shifted = s1 << 9
    w[i + 2] ^= w[i]
    w[i + 3] ^= s1
    w[i + 1] ^= w[i + 2]
    w[i] ^= w[i + 3]
    w[i + 2] ^= shifted
    w[i + 3] = (w[i + 3] << 11) | (w[i + 3] >>> 21)
    return result
  }

  /** Evenly spread over [0, 1). */
  fraction(stream: number): number {
    return this.next(stream) / 4294967296
  }

  chance(stream: number, probability: number): boolean {
    if (probability <= 0) return false
    return this.fraction(stream) < probability
  }

  below(stream: number, limit: number): number {
    return Math.floor(this.fraction(stream) * limit)
  }

  /** Exponentially distributed whole microseconds: many short values, a few long ones. */
  exponential(stream: number, mean: number): number {
    return Math.round(-ln((this.next(stream) + 1) / 4294967296) * mean)
  }

  snapshot(): Uint32Array {
    return this.words.slice()
  }

  restore(words: Uint32Array): void {
    this.words = words.slice()
  }
}

/** FNV-1a over the characters of a name. */
function hashName(name: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < name.length; i++) hash = Math.imul(hash ^ name.charCodeAt(i), 0x01000193)
  return hash >>> 0
}
