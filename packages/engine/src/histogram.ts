/**
 * Counts latencies in a fixed number of buckets, however many requests there are.
 *
 * Below 16 microseconds each value has its own bucket. Above that, every
 * doubling is split into 16 equal parts, so a reported percentile is at most
 * about 6% above the true value.
 */
const PARTS = 16
const DOUBLINGS = 32
export const HISTOGRAM_SIZE = PARTS * (DOUBLINGS + 1)

export const createHistogram = (): Int32Array => new Int32Array(HISTOGRAM_SIZE)

export function bucketOf(micros: number): number {
  if (micros < PARTS) return micros
  // Math.clz32 counts leading zero bits, which gives the position of the highest one.
  const high = Math.floor(micros / 4294967296)
  if (high > 0) return HISTOGRAM_SIZE - 1
  const highestBit = 31 - Math.clz32(micros)
  const part = (micros >>> (highestBit - 4)) & (PARTS - 1)
  return Math.min(HISTOGRAM_SIZE - 1, (highestBit - 3) * PARTS + part)
}

/** The largest value that falls in a bucket. */
export function bucketTop(bucket: number): number {
  if (bucket < PARTS) return bucket
  let width = 1
  for (let i = Math.floor(bucket / PARTS); i > 1; i--) width *= 2
  return (PARTS + (bucket % PARTS) + 1) * width - 1
}

/** The latency that the given share of requests did not exceed. Returns 0 when there are none. */
export function percentile(share: number, ...histograms: readonly Int32Array[]): number {
  let total = 0
  for (const histogram of histograms) for (let i = 0; i < HISTOGRAM_SIZE; i++) total += histogram[i]
  if (total === 0) return 0
  const wanted = Math.ceil(total * share)
  let seen = 0
  for (let i = 0; i < HISTOGRAM_SIZE; i++) {
    for (const histogram of histograms) seen += histogram[i]
    if (seen >= wanted) return bucketTop(i)
  }
  return bucketTop(HISTOGRAM_SIZE - 1)
}
