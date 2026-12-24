'use client'
import { EdgeColumn, FRAME_MICROS } from '@faultline/engine'
import { useReactFlow } from '@xyflow/react'
import { useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import type { Recording } from '@/sim/recording'
import type { Curve } from './geometry'
import { curveBetween, pointOn } from './geometry'
import { useDesign, useSession } from './session'

/** Includes about a tenth that has just arrived, so 2000 can really be visible. */
export const MAX_DOTS = 2400
export const MIN_DOTS = 300
/** More than this on one wire looks like a solid line and not like traffic. */
const MAX_DOTS_PER_WIRE = 64
/** How long a dot travels, in real milliseconds. Real latencies are far too short to see. */
const TRAVEL_MS = 900

/**
 * Decides how many dots this device can draw. The simulation itself is never reduced.
 * It watches the average time between two pictures. One long pause, for
 * example while a run starts, says nothing about drawing, so it counts little.
 */
export class DotBudget {
  dots = MAX_DOTS
  private average = 16
  private smooth = 0
  /** How many smooth pictures it takes to try more dots again. Grows, so the number does not go up and down for ever. */
  private patience = 240

  drawn(gapMs: number): void {
    this.average = this.average * 0.95 + Math.min(50, gapMs) * 0.05
    this.smooth = this.average < 20 ? this.smooth + 1 : 0
    if (this.average > 24 && this.dots > MIN_DOTS) {
      this.dots /= 2
      this.average = 16
      this.patience *= 2
    } else if (this.smooth > this.patience && this.dots < MAX_DOTS) {
      this.dots *= 2
      this.smooth = 0
    }
  }
}

/** A repeatable value in [0, 1) for a connection and a frame, so a moment always looks the same. */
function scatter(edge: number, frame: number, salt: number): number {
  let n = Math.imul(edge + 1, 0x9e3779b1) ^ Math.imul(frame + 1, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35)
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d)
  return ((n ^ (n >>> 13)) >>> 0) / 4294967296
}

type Draw = (x: number, y: number, failed: boolean) => void

/**
 * Places the dots for one moment. The result depends only on the recording and
 * the time, which is why scrubbing needs nothing else. Returns how many
 * requests one dot stands for.
 */
export function placeDots(recording: Recording, curves: readonly (Curve | null)[], ids: readonly string[], simTime: number, speed: number, budget: number, draw: Draw): number {
  const travel = TRAVEL_MS * 1000 * speed
  const last = Math.min(recording.frameCount - 1, Math.floor(simTime / FRAME_MICROS))
  const first = Math.max(0, Math.floor((simTime - travel) / FRAME_MICROS))
  let requests = 0
  let busiest = 0
  for (const [i, id] of ids.entries()) {
    if (!curves[i]) continue
    let onWire = 0
    for (let frame = first; frame <= last; frame++) onWire += recording.edge(frame, id, EdgeColumn.Sent) + recording.edge(frame, id, EdgeColumn.Failed)
    requests += onWire
    busiest = Math.max(busiest, onWire)
  }
  // Powers of two keep the density steady while the traffic changes a little.
  let perDot = 1
  while (requests / perDot > budget || busiest / perDot > MAX_DOTS_PER_WIRE) perDot *= 2

  ids.forEach((id, i) => {
    const curve = curves[i]
    if (!curve) return
    for (let frame = first; frame <= last; frame++) {
      for (const failed of [false, true]) {
        const count = recording.edge(frame, id, failed ? EdgeColumn.Failed : EdgeColumn.Sent)
        const dots = Math.floor(count / perDot + scatter(i, frame, failed ? 1 : 0))
        for (let dot = 0; dot < dots; dot++) {
          const leftAt = (frame + (dot + scatter(i, frame, dot + 2)) / dots) * FRAME_MICROS
          const progress = (simTime - leftAt) / travel
          if (progress < 0 || progress >= 1) continue
          const { x, y } = pointOn(curve, failed ? 1 - progress : progress)
          draw(x, y, failed)
        }
      }
    }
  })
  return perDot
}

/** Draws traffic with PixiJS, behind the components. */
export function TrafficLayer({ vertical }: { vertical: boolean }) {
  const { simulator } = useSession()
  const design = useDesign()
  const flow = useReactFlow()
  const reducedMotion = useReducedMotion()
  const host = useRef<HTMLDivElement>(null)
  const edges = useRef(design.edges)
  const [perDot, setPerDot] = useState(1)
  useEffect(() => {
    edges.current = design.edges
    simulator.wake()
  }, [design, simulator])

  useEffect(() => {
    const element = host.current
    if (!element || reducedMotion) return
    let stop = (): void => {}
    let cancelled = false
    void startPixi(element).catch(() => {
      // Without WebGL the wires still show load and failures; only the dots are missing.
    })

    async function startPixi(element: HTMLDivElement): Promise<void> {
      const pixi = await import('pixi.js')
      await import('pixi.js/unsafe-eval')
      const app = new pixi.Application()
      await app.init({ backgroundAlpha: 0, antialias: false, autoStart: false, preference: 'webgl', resolution: Math.min(2, window.devicePixelRatio), autoDensity: true, resizeTo: element, sharedTicker: false })
      if (cancelled) return app.destroy(true)
      element.append(app.canvas)

      // A round dot for requests and a square one for failures, drawn at double size to stay sharp.
      const texture = (shape: InstanceType<typeof pixi.Graphics>) => app.renderer.generateTexture({ target: shape, resolution: 2 })
      const round = texture(new pixi.Graphics().circle(8, 8, 7).fill('#fff'))
      const square = texture(new pixi.Graphics().rect(1, 1, 14, 14).fill('#fff'))
      const world = new pixi.Container()
      app.stage.addChild(world)
      const makePool = (dotTexture: typeof round) => {
        const container = new pixi.ParticleContainer({ texture: dotTexture, dynamicProperties: { position: true } })
        const dots = Array.from({ length: MAX_DOTS }, () => new pixi.Particle({ texture: dotTexture, x: -1e6, y: -1e6, anchorX: 0.5, anchorY: 0.5, scaleX: 0.42, scaleY: 0.42 }))
        container.addParticle(...dots)
        world.addChild(container)
        return { container, dots, used: 0, before: 0 }
      }
      const pools = [makePool(round), makePool(square)]

      const paintColors = (): void => {
        const style = getComputedStyle(document.documentElement)
        const colors = [style.getPropertyValue('--ink-soft').trim(), style.getPropertyValue('--failing').trim()]
        pools.forEach((pool, i) => {
          for (const dot of pool.dots) dot.tint = colors[i]
          pool.container.update()
        })
      }
      paintColors()
      const themeWatcher = new MutationObserver(() => {
        paintColors()
        simulator.wake()
      })
      themeWatcher.observe(document.documentElement, { attributeFilter: ['data-theme'] })

      const budget = new DotBudget()
      let lastPaint = 0
      const paint = (): void => {
        const { recording, simTime, speed, playing } = simulator
        const start = performance.now()
        if (playing && lastPaint > 0) budget.drawn(start - lastPaint)
        lastPaint = playing ? start : 0

        const viewport = flow.getViewport()
        world.position.set(viewport.x, viewport.y)
        world.scale.set(viewport.zoom)
        for (const pool of pools) pool.used = 0
        if (recording) {
          const curves = edges.current.map((edge) => {
            const from = flow.getNode(edge.from)?.position
            const to = flow.getNode(edge.to)?.position
            return from && to && recording.has(edge.id) ? curveBetween(from, to, vertical) : null
          })
          setPerDot(placeDots(recording, curves, edges.current.map((edge) => edge.id), simTime, speed, budget.dots, (x, y, failed) => {
            const pool = pools[failed ? 1 : 0]
            if (pool.used === MAX_DOTS) return
            const dot = pool.dots[pool.used++]
            dot.x = x
            dot.y = y
          }))
        }
        for (const pool of pools) {
          for (let i = pool.used; i < pool.before; i++) pool.dots[i].x = -1e6
          pool.before = pool.used
        }
        simulator.dotsShown = pools[0].used + pools[1].used
        app.render()
      }
      const removePaint = simulator.onPaint(paint)
      const resizeWatcher = new ResizeObserver(() => {
        app.resize()
        simulator.wake()
      })
      resizeWatcher.observe(element)
      stop = () => {
        removePaint()
        themeWatcher.disconnect()
        resizeWatcher.disconnect()
        app.destroy({ removeView: true }, { children: true, texture: true })
      }
    }
    return () => {
      cancelled = true
      stop()
    }
  }, [flow, reducedMotion, simulator, vertical])

  return (
    <>
      <div ref={host} className="pointer-events-none absolute inset-0" style={{ zIndex: 0 }} aria-hidden data-testid="traffic" />
      {simulator.recording && !reducedMotion && (
        <p className="tabular caption pointer-events-none absolute right-20 bottom-2 left-3" style={{ zIndex: 5 }}>
          {perDot === 1 ? 'Each dot is one request' : `Each dot stands for ${perDot} requests`}, slowed down so you can see it.
        </p>
      )}
    </>
  )
}
