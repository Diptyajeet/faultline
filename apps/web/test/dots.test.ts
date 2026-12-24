import { describe, expect, test, vi } from 'vitest'
import { DotBudget, MAX_DOTS, MIN_DOTS } from '@/components/editor/traffic-layer'

vi.mock('@xyflow/react', () => ({}))
vi.mock('motion/react', () => ({}))

const draw = (budget: DotBudget, gapMs: number, times: number): void => {
  for (let i = 0; i < times; i++) budget.drawn(gapMs)
}

describe('number of dots', () => {
  test('one long pause changes nothing', () => {
    const budget = new DotBudget()
    draw(budget, 16.7, 100)
    budget.drawn(3000)
    draw(budget, 16.7, 100)
    expect(budget.dots).toBe(MAX_DOTS)
  })

  test('a slow device gets fewer dots, but never too few', () => {
    const budget = new DotBudget()
    draw(budget, 33, 60)
    expect(budget.dots).toBeLessThan(MAX_DOTS)
    draw(budget, 60, 2000)
    expect(budget.dots).toBe(MIN_DOTS)
  })

  test('the dots come back when drawing is smooth again', () => {
    const budget = new DotBudget()
    draw(budget, 33, 15)
    expect(budget.dots).toBe(MAX_DOTS / 2)
    draw(budget, 16.7, 600)
    expect(budget.dots).toBe(MAX_DOTS)
  })
})
