import type { Awareness } from 'y-protocols/awareness'
import { z } from 'zod'

/**
 * What people tell each other about themselves. It is never saved. It comes from
 * other browsers, so it is checked like any other input.
 */
const presenceSchema = z.object({
  user: z.object({ id: z.string().max(80), name: z.string().max(80) }),
  selected: z.array(z.string().max(64)).max(200).catch([]),
  cursor: z.object({ x: z.number(), y: z.number() }).nullable().catch(null),
  view: z.object({ x: z.number(), y: z.number(), zoom: z.number().min(0.05).max(5) }).nullable().catch(null),
})
export type Presence = z.infer<typeof presenceSchema>
export type Person = Presence['user'] & { clientId: number; color: string; selected: readonly string[] }

/** None of these is green, amber, red or blue, which mean something else here. */
const COLORS = ['#c79bf2', '#f09ac0', '#7fd1cf', '#d9c48f', '#a9b4f5', '#e0a58a', '#b9d27c', '#d3a6d9']
export function colorOf(id: string): string {
  let sum = 0
  for (const char of id) sum = (sum * 31 + char.charCodeAt(0)) >>> 0
  return COLORS[sum % COLORS.length]
}

export function readPresence(awareness: Awareness, clientId: number): Presence | null {
  const state = presenceSchema.safeParse(awareness.getStates().get(clientId))
  return state.success ? state.data : null
}

/** Everyone else in the room, in a fixed order. */
export function othersIn(awareness: Awareness): Person[] {
  return [...awareness.getStates().keys()].filter((id) => id !== awareness.clientID).sort((a, b) => a - b).flatMap((clientId) => {
    const state = readPresence(awareness, clientId)
    return state ? [{ ...state.user, clientId, color: colorOf(state.user.id), selected: state.selected }] : []
  })
}
