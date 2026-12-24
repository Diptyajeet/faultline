import type { FaultEvent } from '@faultline/engine'
import { FRAME_MICROS, NodeColumn, Runner, secondsToMicros, SystemColumn } from '@faultline/engine'
import { shopDesign } from '@faultline/shared'
import { describe, expect, it } from 'vitest'
import type { Curve } from '@/components/editor/geometry'
import { curveBetween, pointOn } from '@/components/editor/geometry'
import { placeDots } from '@/components/editor/traffic-layer'
import { Recording } from '@/sim/recording'

const death: FaultEvent = { id: 'x', atSimTime: secondsToMicros(5), type: 'killComponent', target: 'orders', params: {} }

function record(seconds: number, faults: FaultEvent[] = []) {
  const runner = new Runner(shopDesign, 1, faults)
  const recording = new Recording(runner.layout)
  for (let i = 1; i <= seconds * 2; i++) recording.add(runner.runUntil(secondsToMicros(i / 2)))
  return { runner, recording }
}

describe('recording', () => {
  it('keeps every frame, also when it grows', () => {
    const { runner, recording } = record(80)
    expect(recording.frameCount).toBe(800)
    const completed = recording.sum((frame) => recording.system(frame, SystemColumn.Completed), 799, 800)
    expect(completed).toBe(runner.totals().completed)
  })

  it('is the same after a late fault as if the fault had been known', () => {
    const known = record(10, [death]).recording
    const { runner, recording } = record(10)
    const validUntil = runner.addFault(death)!
    recording.cutAfter(validUntil)
    expect(recording.frameCount).toBeLessThan(50)
    recording.add(runner.runUntil(secondsToMicros(10)))
    expect(recording.frameCount).toBe(known.frameCount)
    expect(recording.events).toEqual(known.events)
    for (let frame = 0; frame < known.frameCount; frame++) {
      expect(recording.node(frame, 'shop-a', NodeColumn.Failed)).toBe(known.node(frame, 'shop-a', NodeColumn.Failed))
    }
  })

  it('answers zero for unknown components and moments', () => {
    const { recording } = record(1)
    expect(recording.node(0, 'ghost', 0)).toBe(0)
    expect(recording.system(-1, 0)).toBe(0)
    expect(recording.system(999, 0)).toBe(0)
  })
})

describe('dots', () => {
  const curve: Curve = curveBetween({ x: 0, y: 0 }, { x: 300, y: 100 })
  const ids = shopDesign.edges.map((edge) => edge.id)
  const at = (recording: Recording, simTime: number, budget = 2000) => {
    const dots: { x: number; y: number; failed: boolean }[] = []
    const perDot = placeDots(recording, ids.map(() => curve), ids, simTime, 1, budget, (x, y, failed) => dots.push({ x, y, failed }))
    return { dots, perDot }
  }

  it('are always the same for the same moment', () => {
    const { recording } = record(10, [death])
    expect(at(recording, 7.3 * secondsToMicros(1))).toEqual(at(recording, 7.3 * secondsToMicros(1)))
  })
  it('stay within the budget and show failures only after the fault', () => {
    const { recording } = record(10, [death])
    expect(at(recording, secondsToMicros(4)).dots.some((dot) => dot.failed)).toBe(false)
    expect(at(recording, secondsToMicros(8)).dots.some((dot) => dot.failed)).toBe(true)
    const few = at(recording, secondsToMicros(8), 50)
    expect(few.dots.length).toBeLessThanOrEqual(80)
    expect(few.perDot).toBeGreaterThan(at(recording, secondsToMicros(8)).perDot)
  })
  it('are never drawn before their time', () => {
    const { recording } = record(1)
    expect(at(recording, FRAME_MICROS / 1000).dots.every((dot) => dot.x < 300)).toBe(true)
  })
  it('travel from one component to the other', () => {
    expect(pointOn(curve, 0)).toEqual({ x: 208, y: 38 })
    expect(pointOn(curve, 1)).toEqual({ x: 300, y: 138 })
  })
})
