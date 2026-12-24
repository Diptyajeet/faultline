import { NODE_COLUMNS, NodeColumn, Runner, secondsToMicros, SYSTEM_COLUMNS } from '@faultline/engine'
import type { Design } from '@faultline/shared'
import { brokenRules, faultsFor } from './rules'
import type { Challenge } from './types'

/** Several fixed seeds, so that one lucky run does not pass. The first is also used for practice. */
export const SEEDS = [11, 23, 47, 95, 191] as const

export type GoalResult = { name: 'success' | 'p95Ms' | 'leftInQueues' | 'cost'; target: number; /** From the worst run. */ worst: number; met: boolean }
export type Score = {
  passed: boolean
  /** 0 to 100 */
  points: number
  goals: GoalResult[]
  /** For each seed, whether that run reached every goal. */
  runs: boolean[]
  /** If this is not empty, nothing was simulated. */
  brokenRules: string[]
}

export type ScoreLimits = {
  /** Highest number of simulation events in all runs together. */
  events: number
  /** Called after each simulated second, to let other work happen or to stop by throwing. */
  between?: () => Promise<void> | void
}
export class TooHeavyError extends Error {}
export const DEFAULT_LIMITS: ScoreLimits = { events: 6_000_000 }

/** A message that was given up is much worse than one that still waits. */
const GIVEN_UP = 1000

type Measured = Record<GoalResult['name'], number>

/** Runs a design against a challenge with every seed. The browser and the server use this same function. */
export async function scoreDesign(challenge: Challenge, design: Design, limits: ScoreLimits = DEFAULT_LIMITS): Promise<Score> {
  const problems = brokenRules(challenge, design)
  if (problems.length > 0) return { passed: false, points: 0, goals: [], runs: [], brokenRules: problems }
  const runs: Measured[] = []
  let events = 0
  for (const seed of SEEDS) {
    const { measured, processed } = await runOnce(challenge, design, seed, limits, events)
    runs.push(measured)
    events = processed
  }
  return { ...judge(challenge, runs), brokenRules: [] }
}

async function runOnce(challenge: Challenge, design: Design, seed: number, limits: ScoreLimits, eventsBefore: number): Promise<{ measured: Measured; processed: number }> {
  const runner = new Runner(design, seed, faultsFor(challenge, design))
  let gaveUp = 0
  let lastRow = new Float32Array(0)
  let processed = eventsBefore
  for (let second = 1; second <= challenge.seconds; second++) {
    const batch = runner.runUntil(secondsToMicros(second))
    gaveUp += batch.events.filter((event) => event.type === 'deadLetter').length
    if (batch.frameCount > 0) lastRow = batch.data.slice(-batch.stride)
    processed = eventsBefore + runner.totals().eventsProcessed
    if (processed > limits.events) throw new TooHeavyError('This design needs too much computing time to be scored.')
    await limits.between?.()
  }
  const { completed, failed, p95Ms, monthlyCost } = runner.totals()
  const waiting = design.nodes.filter((node) => node.kind === 'queue')
    .reduce((sum, node) => sum + lastRow[SYSTEM_COLUMNS + runner.layout.nodeIds.indexOf(node.id) * NODE_COLUMNS + NodeColumn.QueueDepth], 0)
  return {
    measured: { success: completed + failed > 0 ? completed / (completed + failed) : 0, p95Ms, leftInQueues: waiting + gaveUp * GIVEN_UP, cost: monthlyCost },
    processed,
  }
}

function judge({ goals }: Challenge, runs: Measured[]): Omit<Score, 'brokenRules'> {
  const worst = (name: keyof Measured, pick: typeof Math.max): number => pick(...runs.map((run) => run[name]))
  const results: GoalResult[] = [{ name: 'success', target: goals.success, worst: worst('success', Math.min), met: false }]
  if (goals.p95Ms !== undefined) results.push({ name: 'p95Ms', target: goals.p95Ms, worst: worst('p95Ms', Math.max), met: false })
  if (goals.leftInQueues !== undefined) results.push({ name: 'leftInQueues', target: goals.leftInQueues, worst: worst('leftInQueues', Math.max), met: false })
  results.push({ name: 'cost', target: goals.budget, worst: worst('cost', Math.max), met: false })
  const reaches = (goal: GoalResult, value: number): boolean => (goal.name === 'success' ? value >= goal.target : value <= goal.target)
  for (const goal of results) goal.met = reaches(goal, goal.worst)
  const passed = results.every((goal) => goal.met)
  return {
    passed, points: passed ? pointsForPassing(results) : pointsForTrying(results), goals: results,
    runs: runs.map((run) => results.every((goal) => reaches(goal, run[goal.name]))),
  }
}

/** Passing gives 70 points. The rest is for money: all 30 for using half of the budget or less. */
function pointsForPassing(goals: GoalResult[]): number {
  const cost = goals.find((goal) => goal.name === 'cost')!
  return 70 + Math.round(30 * Math.min(1, (1 - cost.worst / cost.target) * 2))
}

/** Up to 60 points show how close it was. */
function pointsForTrying(goals: GoalResult[]): number {
  const closeness = goals.map((goal) => goal.met ? 1 : goal.name === 'success' ? goal.worst / goal.target : goal.target / goal.worst)
  return Math.floor(60 * (closeness.reduce((sum, each) => sum + each, 0) / goals.length))
}
