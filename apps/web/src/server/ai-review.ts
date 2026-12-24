import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import type { AiReview, Design } from '@faultline/shared'
import { applyChanges, EDGE_FIELDS, NODE_FIELDS, reviewDesign } from '@faultline/shared'
import { z } from 'zod'

const MODEL = 'claude-opus-5-6'
const MOST_SUGGESTIONS = 3

const answerSchema = z.object({
  explanation: z.string().describe('Two or three short paragraphs of plain text.'),
  suggestions: z.array(z.object({
    reason: z.string().describe('One sentence: what gets better, and what it costs.'),
    changes: z.array(z.object({ target: z.string(), setting: z.string(), value: z.union([z.number(), z.string(), z.boolean()]) })),
  })),
})

const INSTRUCTIONS = `You explain weak points of a simulated distributed system to somebody who is learning system design.

You get a design as JSON and the findings of a rule-based check. Components are called [n1], [n2] and so on. Always write them exactly like that, with the brackets, because they are replaced by their names. Connections have ids like c1. In your text, name the two components instead.

Explain in plain language how the findings belong together: what would fail first, what would follow, and which one to fix first. Use everyday words, no headings, no lists and no markdown. Stay under 150 words. Only talk about what is in the design. This is a simplified teaching model, so do not predict real capacity or real costs.

Then suggest at most ${MOST_SUGGESTIONS} improvements that go beyond the fixes listed with the findings, or none if there is nothing useful. A suggestion only changes settings of existing components (target n1) or connections (target c1). These are the settings, with their limits:
${JSON.stringify({ components: NODE_FIELDS, connections: EDGE_FIELDS })}`

/** The answer could not be used. The visitor may try again. */
export class NoAnswerError extends Error {}

/**
 * Asks Claude to explain the findings. Names and ids are written by users, so
 * they never reach the model: it sees [n1] and c1, and they are put back into
 * its answer. A name can therefore not contain an instruction. Whatever comes
 * back is checked like any other input, and only the user can apply it.
 */
export async function askForReview(design: Design, client = new Anthropic({ timeout: 45_000, maxRetries: 1 })): Promise<AiReview> {
  const { hidden, names, ids } = hideNames(design)
  const data = {
    components: hidden.nodes.map(({ id, kind, config }) => ({ id, kind, settings: config })),
    connections: hidden.edges.map(({ id, from, to, config }) => ({ id, from, to, settings: config })),
    findings: reviewDesign(hidden).map(({ title, detail, fix }) => ({ title, detail, fix })),
  }
  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 8000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: [{ type: 'text', text: INSTRUCTIONS, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: JSON.stringify(data) }],
    output_config: { effort: 'low', format: betaZodOutputFormat(answerSchema) },
  }).catch((error: unknown) => {
    // The library also throws a plain error when the text is not the JSON we asked for.
    throw error instanceof Anthropic.APIError ? error : new NoAnswerError(String(error))
  })
  if (response.stop_reason !== 'end_turn' || !response.parsed_output) throw new NoAnswerError(`Stopped: ${response.stop_reason}`)

  const withNames = (text: string): string => text.replace(/\[(n\d+)\]/g, (all, id: string) => names.get(id) ?? all)
  const { explanation, suggestions } = response.parsed_output
  return {
    explanation: withNames(explanation).slice(0, 3000),
    suggestions: suggestions
      .filter(({ changes }) => changes.length > 0 && applyChanges(hidden, changes) !== null)
      .slice(0, MOST_SUGGESTIONS)
      .map(({ reason, changes }) => ({ reason: withNames(reason).slice(0, 500), changes: changes.map((change) => ({ ...change, target: ids.get(change.target)! })) })),
  }
}

function hideNames(design: Design): { hidden: Design; names: Map<string, string>; ids: Map<string, string> } {
  const short = new Map([...design.nodes.map(({ id }, i) => [id, `n${i + 1}`] as const), ...design.edges.map(({ id }, i) => [id, `c${i + 1}`] as const)])
  const shorten = (id: string): string => short.get(id)!
  return {
    hidden: {
      nodes: design.nodes.map((node) => ({ ...node, id: shorten(node.id), name: `[${shorten(node.id)}]` })),
      edges: design.edges.map((edge) => ({ ...edge, id: shorten(edge.id), from: shorten(edge.from), to: shorten(edge.to) })),
    },
    names: new Map(design.nodes.map((node) => [shorten(node.id), node.name])),
    ids: new Map([...short].map(([id, name]) => [name, id])),
  }
}
