import type { Challenge, Score } from '@faultline/challenges'
import { DEFAULT_LIMITS, scoreDesign, TooHeavyError } from '@faultline/challenges'
import type { Design } from '@faultline/shared'

const MOST_MS = 8000
/** Scoring keeps a processor busy, so only a few may happen at once in each server process. */
const MOST_AT_ONCE = 2
let running = 0

export class BusyError extends Error {}

/** Scores a design here on the server. Other requests get their turn after each simulated second. */
export async function scoreOnServer(challenge: Challenge, design: Design, mostMs = MOST_MS): Promise<Score> {
  if (running >= MOST_AT_ONCE) throw new BusyError()
  running++
  const start = performance.now()
  try {
    return await scoreDesign(challenge, design, {
      ...DEFAULT_LIMITS,
      between: async () => {
        if (performance.now() - start > mostMs) throw new TooHeavyError('This design takes too long to score.')
        await new Promise((resolve) => setImmediate(resolve))
      },
    })
  } finally {
    running--
  }
}
