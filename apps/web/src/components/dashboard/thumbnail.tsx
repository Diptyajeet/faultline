import type { Design } from '@faultline/shared'
import { curveBetween, curvePath, NODE_HEIGHT, NODE_WIDTH } from '@/components/editor/geometry'

/** The design itself, drawn small. */
export function Thumbnail({ design }: { design: Design }) {
  const { nodes, edges } = design
  if (nodes.length === 0) return <div className="flex size-full items-center justify-center text-[12px] text-faint">Empty</div>
  const [left, top] = [Math.min(...nodes.map((n) => n.x)), Math.min(...nodes.map((n) => n.y))]
  const width = Math.max(...nodes.map((n) => n.x)) + NODE_WIDTH - left
  const height = Math.max(...nodes.map((n) => n.y)) + NODE_HEIGHT - top
  const placed = new Map(nodes.map((node) => [node.id, node]))
  return (
    <svg viewBox={`${left - 60} ${top - 60} ${width + 120} ${height + 120}`} className="size-full" aria-hidden>
      {edges.map((edge) => <path key={edge.id} d={curvePath(curveBetween(placed.get(edge.from)!, placed.get(edge.to)!))} fill="none" stroke="var(--line-strong)" strokeWidth={5} />)}
      {nodes.map((node) => (
        <g key={node.id}>
          <rect x={node.x} y={node.y} width={NODE_WIDTH} height={NODE_HEIGHT} rx={8} fill="var(--raised)" stroke="var(--line-strong)" strokeWidth={3} />
          <rect x={node.x + 22} y={node.y + 20} width={Math.min(150, 24 + node.name.length * 9)} height={12} rx={3} fill="var(--ink-soft)" />
          <rect x={node.x + 22} y={node.y + 44} width={70} height={9} rx={3} fill="var(--line-strong)" />
        </g>
      ))}
    </svg>
  )
}
