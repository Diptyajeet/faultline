import { Runner, secondsToMicros } from '../src'
import { benchDesign } from './design'

/** Runs the benchmark design for a number of real seconds. The runner includes snapshots, as in the app. */
export function measureEventsPerSecond(realSeconds: number): { eventsPerSecond: number; simulatedSeconds: number } {
  const warmUp = new Runner(benchDesign, 1)
  warmUp.runUntil(secondsToMicros(10))
  const runner = new Runner(benchDesign, 2)
  const start = performance.now()
  let simulated = 0
  while (performance.now() - start < realSeconds * 1000) runner.runUntil(secondsToMicros((simulated += 1)))
  const elapsed = (performance.now() - start) / 1000
  return { eventsPerSecond: Math.round(runner.totals().eventsProcessed / elapsed), simulatedSeconds: simulated }
}
