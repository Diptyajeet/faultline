import type { NodeKind } from '@faultline/engine'

/** One simple drawing for each kind of component, so kinds differ by shape and not by colour. */
const PATHS: Record<NodeKind, string> = {
  source: 'M8 8.2a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2M3 17c0-3.2 2.2-5.4 5-5.4s5 2.2 5 5.4M15 7l3.5 3.5L15 14M18 10.5h-4',
  loadBalancer: 'M2 10h5M7 10l5-6h6M7 10h11M7 10l5 6h6M16 2l2 2-2 2M16 8l2 2-2 2M16 14l2 2-2 2',
  service: 'M3 3h14v5.5H3zM3 11.5h14V17H3zM6 5.75h.01M6 14.25h.01M10 5.75h4M10 14.25h4',
  database: 'M3 5c0-1.7 3.1-3 7-3s7 1.3 7 3-3.1 3-7 3-7-1.3-7-3zM3 5v10c0 1.7 3.1 3 7 3s7-1.3 7-3V5M3 10c0 1.7 3.1 3 7 3s7-1.3 7-3',
  cache: 'M11 2 4 11.5h5L8 18l7.5-9.5H10.2z',
  queue: 'M2 5h3.5v10H2zM8.25 5h3.5v10h-3.5zM14.5 5H18v10h-3.5z',
  externalApi: 'M6 15.5a4 4 0 0 1-.4-8A5 5 0 0 1 15 8.2a3.7 3.7 0 0 1-.5 7.3zM10 9v4M8 11h4',
}

export function KindGlyph({ kind, size = 20 }: { kind: NodeKind; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[kind]} />
    </svg>
  )
}

/** The mark: a flat trace, then the shock. */
export function BrandMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size * 1.4} height={size} viewBox="0 0 34 24" fill="none" aria-hidden>
      <path d="M1 12h8l3-9 5 19 4-13 2 3h10" stroke="var(--failing)" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

export const STATUS_NAMES = ['Healthy', 'Strained', 'Failing', 'Down', 'Recovering'] as const
export const STATUS_COLORS = ['var(--healthy)', 'var(--strained)', 'var(--failing)', 'var(--failing)', 'var(--recovering)'] as const

/** Each state has its own shape as well as its own colour. */
export function StatusShape({ status, size = 10 }: { status: number; size?: number }) {
  const shapes = [
    <circle key={0} cx="5" cy="5" r="3.5" />,
    <path key={1} d="M5 .8 9.5 9H.5z" />,
    <path key={2} d="M5 .3 9.7 5 5 9.7.3 5z" />,
    <path key={3} d="M1 2.8 2.8 1 5 3.2 7.2 1 9 2.8 6.8 5 9 7.2 7.2 9 5 6.8 2.8 9 1 7.2 3.2 5z" />,
    <path key={4} d="M5 .8 9.2 5.2H6.5V9.2h-3V5.2H.8z" />,
  ]
  return <svg width={size} height={size} viewBox="0 0 10 10" fill={STATUS_COLORS[status]} aria-hidden>{shapes[status]}</svg>
}
