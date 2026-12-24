export const NODE_WIDTH = 208
export const NODE_HEIGHT = 76

type Point = { x: number; y: number }
/** The four points of a cubic Bezier curve. */
export type Curve = [Point, Point, Point, Point]

/**
 * On a phone, designs run from top to bottom, where there is more room. The
 * factors keep components apart that do not overlap in the normal layout.
 */
export const turned = ({ x, y }: Point): Point => ({ x: y * 2.4, y: x * 0.5 })

/** From the end of one component to the start of another. The wire and the dots both use this. */
export function curveBetween(from: Point, to: Point, vertical = false): Curve {
  if (vertical) {
    const start = { x: from.x + NODE_WIDTH / 2, y: from.y + NODE_HEIGHT }
    const end = { x: to.x + NODE_WIDTH / 2, y: to.y }
    const reach = Math.max(20, Math.abs(end.y - start.y) / 2)
    return [start, { x: start.x, y: start.y + reach }, { x: end.x, y: end.y - reach }, end]
  }
  const start = { x: from.x + NODE_WIDTH, y: from.y + NODE_HEIGHT / 2 }
  const end = { x: to.x, y: to.y + NODE_HEIGHT / 2 }
  const distance = end.x - start.x
  const reach = distance >= 0 ? Math.max(24, distance / 2) : 24 + 6 * Math.sqrt(-distance)
  return [start, { x: start.x + reach, y: start.y }, { x: end.x - reach, y: end.y }, end]
}

export const curvePath = ([a, b, c, d]: Curve): string => `M${a.x},${a.y} C${b.x},${b.y} ${c.x},${c.y} ${d.x},${d.y}`

export function pointOn([a, b, c, d]: Curve, t: number): Point {
  const s = 1 - t
  const [w0, w1, w2, w3] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t]
  return { x: w0 * a.x + w1 * b.x + w2 * c.x + w3 * d.x, y: w0 * a.y + w1 * b.y + w2 * c.y + w3 * d.y }
}
