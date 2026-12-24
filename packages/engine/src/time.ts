/** Simulated time is always a whole number of microseconds. */
export const MICROS_PER_MS = 1_000
export const MICROS_PER_SECOND = 1_000_000

export const msToMicros = (ms: number): number => Math.round(ms * MICROS_PER_MS)
export const secondsToMicros = (seconds: number): number => Math.round(seconds * MICROS_PER_SECOND)

/** One row of measurements is recorded for every frame of simulated time. */
export const FRAME_MICROS = 100_000
export const FRAMES_PER_SECOND = MICROS_PER_SECOND / FRAME_MICROS
