import type { DesignSnapshot, FaultType, SimEvent } from '@faultline/engine'
import { BreakerState, MICROS_PER_SECOND, NodeStatus, Reason } from '@faultline/engine'

export type Step = { time: number; target?: string; text: string; tone: 'fault' | 'bad' | 'good' | 'neutral' }

const FAULT_TEXT: Record<FaultType, (name: string) => string> = {
  killInstance: (name) => `A server of ${name} was killed.`,
  killComponent: (name) => `${name} was killed.`,
  addLatency: (name) => `${name} became slow.`,
  dropPackets: (name) => `${name} began to lose messages.`,
  cutConnection: (name) => `${name} was cut.`,
  trafficSpike: (name) => `${name} sent a spike of traffic.`,
  cacheFlush: (name) => `${name} was emptied.`,
  heal: (name) => `${name} was repaired.`,
}

const REASON_TEXT: Record<number, string> = {
  [Reason.Timeout]: 'it waited too long for an answer',
  [Reason.Refused]: 'nothing was there to answer it',
  [Reason.QueueFull]: 'a waiting line was full',
  [Reason.BreakerOpen]: 'a circuit breaker was open',
  [Reason.RateLimited]: 'a rate limit was reached',
  [Reason.RemoteError]: 'an external service returned an error',
  [Reason.NoRoute]: 'there was nowhere to send it',
  [Reason.Reset]: 'the server working on it died',
}

export function makeNamer(design: DesignSnapshot): (id: string) => string {
  const nodes = new Map(design.nodes.map((node) => [node.id, node.name]))
  const edges = new Map(design.edges.map((edge) => [edge.id, `${nodes.get(edge.from)} → ${nodes.get(edge.to)}`]))
  return (id) => nodes.get(id) ?? edges.get(id) ?? 'Something'
}

/** One recorded event in plain words, or null when it is not worth telling. */
export function describeEvent(event: SimEvent, nameOf: (id: string) => string): Step | null {
  const name = nameOf(event.target)
  const step = (text: string, tone: Step['tone']): Step => ({ time: event.time, target: event.target, text, tone })
  switch (event.type) {
    case 'fault':
      return step(FAULT_TEXT[event.faultType!](name), event.faultType === 'heal' ? 'good' : 'fault')
    case 'faultEnded':
      return step(`The fault on ${name} ended.`, 'good')
    case 'firstError':
      return step(`The first request failed: ${REASON_TEXT[event.value] ?? 'unknown reason'}.`, 'bad')
    case 'failoverStarted':
      return step(`${name} lost its primary. A replica is taking over.`, 'bad')
    case 'failoverFinished':
      return step(`A replica of ${name} became the primary.`, 'good')
    case 'scaled':
      return step(`${name} changes to ${event.value} ${event.value === 1 ? 'instance' : 'instances'}.`, 'neutral')
    case 'deadLetter':
      return step(`${name} gave up on a message for the first time.`, 'bad')
    case 'breaker':
      if (event.value === BreakerState.Open) return step(`The breaker on ${name} opened.`, 'bad')
      return event.value === BreakerState.Closed ? step(`The breaker on ${name} closed again.`, 'good') : null
    case 'status':
      if (event.value === NodeStatus.Down) return step(`${name} is down.`, 'bad')
      if (event.value === NodeStatus.Failing) return step(`${name} started failing.`, 'bad')
      if (event.value === NodeStatus.Strained) return step(`${name} is strained.`, 'neutral')
      return event.value === NodeStatus.Healthy && event.previous === NodeStatus.Recovering ? step(`${name} recovered.`, 'good') : null
  }
}

export type Explanation = {
  headline: string
  /** The chain of events, each at most once for each component. */
  steps: Step[]
}

/**
 * Tells what broke first and what followed. It only reorders recorded events:
 * the trigger is the last fault before the first trouble, and the chain is the
 * order in which components stopped working.
 */
export function explainRun(events: readonly SimEvent[], design: DesignSnapshot): Explanation {
  const nameOf = makeNamer(design)
  const isTrouble = (event: SimEvent): boolean =>
    event.type === 'status' && (event.value === NodeStatus.Failing || event.value === NodeStatus.Down)
  const firstTrouble = events.find(isTrouble) ?? events.find((event) => event.type === 'status' && event.value === NodeStatus.Strained)
  const faults = events.filter((event) => event.type === 'fault' && event.faultType !== 'heal')

  if (!firstTrouble) {
    if (faults.length === 0) return { headline: 'Nothing has gone wrong yet.', steps: [] }
    const count = faults.length === 1 ? 'one fault' : `${faults.length} faults`
    return { headline: `The system survived ${count}.`, steps: faults.map((event) => describeEvent(event, nameOf)!) }
  }

  const trigger = faults.findLast((event) => event.time <= firstTrouble.time)
  const from = trigger?.time ?? firstTrouble.time
  const steps: Step[] = []
  const told = new Set<string>()
  for (const event of events) {
    if (event.time < from) continue
    const once = `${event.type}:${event.target}:${event.type === 'status' || event.type === 'breaker' ? event.value : event.faultId ?? ''}`
    if (event.type === 'scaled' || told.has(once)) continue
    const step = describeEvent(event, nameOf)
    if (!step) continue
    told.add(once)
    steps.push(step)
  }

  const failed = [...new Set(events.filter((event) => event.time >= from && isTrouble(event)).map((event) => event.target))]
  const others = failed.filter((id) => id !== firstTrouble.target).map(nameOf)
  const first = nameOf(firstTrouble.target)
  const cause = trigger ? describeEvent(trigger, nameOf)!.text : `${first} could not keep up with its load.`
  const consequence = others.length === 0
    ? isTrouble(firstTrouble) ? 'The failure did not spread.' : 'Nothing failed, but it came close.'
    : `The failure spread to ${joinNames(others)} within ${seconds(lastSpread(events, from, isTrouble) - from)}.`
  return { headline: `${cause} ${consequence}`, steps: shorten(steps) }
}

const MOST_STEPS = 12

/** A long story keeps its beginning and its end, and first loses the steps that matter least. */
function shorten(steps: Step[]): Step[] {
  if (steps.length <= MOST_STEPS) return steps
  const important = steps.filter((step) => step.tone !== 'neutral')
  if (important.length <= MOST_STEPS) return important
  return [...important.slice(0, MOST_STEPS - 4), ...important.slice(-4)]
}

function lastSpread(events: readonly SimEvent[], from: number, isTrouble: (event: SimEvent) => boolean): number {
  const seen = new Set<string>()
  let last = from
  for (const event of events) {
    if (event.time < from || !isTrouble(event) || seen.has(event.target)) continue
    seen.add(event.target)
    last = event.time
  }
  return last
}

const joinNames = (names: string[]): string =>
  names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

const seconds = (micros: number): string => {
  const value = Math.max(0.1, micros / MICROS_PER_SECOND)
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} seconds`
}
