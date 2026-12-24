import { z } from 'zod'
import type { DesignEdge, DesignNode, FaultEvent, NodeKind } from '@faultline/engine'
import type { Field } from './fields'
import { EDGE_FIELDS, NODE_FIELDS, NODE_KINDS } from './fields'

export const SCHEMA_VERSION = 1

export const LIMITS = {
  nodes: 60,
  edges: 150,
  faults: 200,
  nameLength: 60,
  /** Longest run that can be watched, in simulated seconds. */
  runSeconds: 1800,
} as const

/** Ids appear in keys and URLs, so only plain characters are allowed. */
export const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
export const nameSchema = z.string().trim().min(1).max(LIMITS.nameLength)
const coordinate = z.number().min(-100_000).max(100_000)

function fieldSchema(field: Field): z.ZodType {
  if (field.type === 'switch') return z.boolean()
  if (field.type === 'choice') return z.enum(Object.keys(field.options) as [string, ...string[]])
  const range = z.number().min(field.min).max(field.max)
  return field.whole ? range.int() : range
}

const configSchema = (fields: Record<string, Field>): z.ZodObject =>
  z.strictObject(Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, fieldSchema(field)])))

export const nodeConfigSchemas = Object.fromEntries(
  NODE_KINDS.map((kind) => [kind, configSchema(NODE_FIELDS[kind] as Record<string, Field>)]),
) as Record<NodeKind, z.ZodObject>
export const edgeConfigSchema = configSchema(EDGE_FIELDS as unknown as Record<string, Field>)

export type PlacedNode = DesignNode & { x: number; y: number }
export type Design = { nodes: PlacedNode[]; edges: DesignEdge[] }

export const nodeSchema = z.discriminatedUnion('kind', NODE_KINDS.map((kind) =>
  z.strictObject({ id: idSchema, kind: z.literal(kind), name: nameSchema, x: coordinate, y: coordinate, config: nodeConfigSchemas[kind] }),
) as never) as unknown as z.ZodType<PlacedNode>

export const edgeSchema = z.strictObject({
  id: idSchema, from: idSchema, to: idSchema, config: edgeConfigSchema,
}) as unknown as z.ZodType<DesignEdge>

export const designSchema = z.strictObject({
  nodes: z.array(nodeSchema).max(LIMITS.nodes),
  edges: z.array(edgeSchema).max(LIMITS.edges),
}).superRefine((design, context) => {
  const ids = [...design.nodes, ...design.edges].map((item) => item.id)
  if (new Set(ids).size !== ids.length) context.addIssue({ code: 'custom', message: 'Ids must be unique.' })
  const nodes = new Set(design.nodes.map((node) => node.id))
  for (const edge of design.edges) {
    if (!nodes.has(edge.from) || !nodes.has(edge.to)) context.addIssue({ code: 'custom', message: 'A connection has no component at one end.' })
  }
}) as unknown as z.ZodType<Design>

export const faultSchema = z.strictObject({
  id: idSchema,
  atSimTime: z.number().int().min(0).max(LIMITS.runSeconds * 1_000_000),
  type: z.enum(['killInstance', 'killComponent', 'addLatency', 'dropPackets', 'cutConnection', 'trafficSpike', 'cacheFlush', 'heal']),
  target: idSchema,
  params: z.strictObject({
    durationMs: z.number().int().min(0).max(3_600_000).optional(),
    extraMs: z.number().min(0).max(60_000).optional(),
    dropRate: z.number().min(0).max(1).optional(),
    multiplier: z.number().min(0).max(50).optional(),
  }),
}) satisfies z.ZodType<FaultEvent>

export const playbackSchema = z.strictObject({
  playing: z.boolean(),
  speed: z.number().min(0.25).max(8),
  /** Simulated microseconds at the moment `serverTime`. */
  simTime: z.number().min(0).max(LIMITS.runSeconds * 1_000_000),
  serverTime: z.number(),
})
export type Playback = z.infer<typeof playbackSchema>

/** Everything needed to repeat a run exactly. */
export const runRecordSchema = z.strictObject({
  runId: idSchema,
  engineVersion: z.string().max(20),
  seed: z.number().int().min(0).max(4_294_967_295),
  design: designSchema,
  faults: z.array(faultSchema).max(LIMITS.faults),
  playback: playbackSchema,
})
export type RunRecord = z.infer<typeof runRecordSchema>

/** A saved run that can be watched again. It is small, because it holds the recipe and not the result. */
export const replaySchema = z.strictObject({ title: nameSchema, savedAt: z.number().int().min(0), run: runRecordSchema })
export type Replay = z.infer<typeof replaySchema>

export const SPEEDS = [0.25, 0.5, 1, 2, 4, 8] as const
