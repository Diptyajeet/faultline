import type { Challenge, GoalResult } from '@faultline/challenges'
import { formatMoney, formatMs } from '@/lib/format'

type Name = GoalResult['name']
const percent = (share: number): string => `${Math.floor(share * 1000) / 10}%`

export const GOALS: Record<Name, { label: string; value: (value: number) => string; target: (value: number) => string }> = {
  success: { label: 'Answered', value: percent, target: (value) => `at least ${percent(value)}` },
  p95Ms: { label: 'p95 response time', value: formatMs, target: (value) => `at most ${formatMs(value)}` },
  leftInQueues: { label: 'Work left at the end', value: (value) => (value >= 1000 ? 'messages lost' : `${value} messages`), target: (value) => `at most ${value} messages, none lost` },
  cost: { label: 'Cost', value: (value) => `${formatMoney(value)} a month`, target: (value) => `at most ${formatMoney(value)} a month` },
}

export function goalsOf({ goals }: Challenge): { name: Name; target: string }[] {
  const all: [Name, number | undefined][] = [['success', goals.success], ['p95Ms', goals.p95Ms], ['leftInQueues', goals.leftInQueues], ['cost', goals.budget]]
  return all.flatMap(([name, target]) => (target === undefined ? [] : [{ name, target: GOALS[name].target(target) }]))
}
