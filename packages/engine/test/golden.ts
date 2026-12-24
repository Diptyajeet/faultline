import { secondsToMicros, Simulation } from '../src'
import { everything, manyFaults } from './designs'

/**
 * Checksum of one fixed run. Node, Chromium, Firefox and WebKit must all produce it.
 * If you change the engine's behaviour on purpose, update it and raise ENGINE_VERSION.
 */
export const GOLDEN_HASH = 'c1cb1e2d555bd9b6'

export function goldenHash(): string {
  const simulation = new Simulation()
  simulation.init(everything, 2024, manyFaults)
  simulation.runUntil(secondsToMicros(25))
  return simulation.hash()
}
