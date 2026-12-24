import type { Design, Replay, Role } from '@faultline/shared'
import { LIMITS, newId } from '@faultline/shared'
import { and, count, desc, eq, lt, notExists, sql } from 'drizzle-orm'
import type { Db } from './db'
import type { LinkRole } from './schema'
import { challengeScores, designs, replays, user } from './schema'

/** Every read and write of designs goes through here, together with its permission check. */

export type StoredDesign = typeof designs.$inferSelect
export type Access = { role: Role; row: StoredDesign }
const DESIGNS_PER_USER = 300
const REPLAYS_PER_USER = 200

/** Who may open a design, and how. Null both for unknown designs and for private ones of others. */
export async function findAccess(db: Db, id: string, userId: string | null): Promise<Access | null> {
  const [row] = await db.select().from(designs).where(eq(designs.id, id))
  if (!row) return null
  if (userId !== null && row.ownerId === userId) return { role: 'owner', row }
  return row.linkRole === 'none' ? null : { role: row.linkRole, row }
}

/** Creates or updates a design. Returns false when the person may not write to it. */
export async function saveDesign(db: Db, id: string, userId: string | null, { title, design, document = null }: { title: string; design: Design; document?: string | null }): Promise<boolean> {
  const content = { title, design, document }
  const access = await findAccess(db, id, userId)
  if (access) {
    if (access.role === 'viewer') return false
    await db.update(designs).set({ ...content, updatedAt: new Date() }).where(eq(designs.id, id))
    return true
  }
  if (userId === null || await countOf(db, designs, userId) >= DESIGNS_PER_USER) return false
  // If the id belongs to a private design of somebody else, nothing is written and nothing is revealed.
  const created = await db.insert(designs).values({ id, ownerId: userId, ...content }).onConflictDoNothing().returning({ id: designs.id })
  return created.length > 0
}

export const listDesigns = (db: Db, userId: string): Promise<Pick<StoredDesign, 'id' | 'title' | 'design' | 'updatedAt'>[]> =>
  db.select({ id: designs.id, title: designs.title, design: designs.design, updatedAt: designs.updatedAt }).from(designs).where(eq(designs.ownerId, userId)).orderBy(desc(designs.updatedAt))

const mine = (id: string, userId: string) => and(eq(designs.id, id), eq(designs.ownerId, userId))

export async function renameDesign(db: Db, id: string, userId: string, title: string): Promise<boolean> {
  return (await db.update(designs).set({ title }).where(mine(id, userId)).returning({ id: designs.id })).length > 0
}

export async function setLinkRole(db: Db, id: string, userId: string, linkRole: LinkRole): Promise<boolean> {
  return (await db.update(designs).set({ linkRole }).where(mine(id, userId)).returning({ id: designs.id })).length > 0
}

export async function deleteDesign(db: Db, id: string, userId: string): Promise<boolean> {
  return (await db.delete(designs).where(mine(id, userId)).returning({ id: designs.id })).length > 0
}

/** A copy is private, whatever the original was. */
export async function duplicateDesign(db: Db, id: string, userId: string): Promise<string | null> {
  const [original] = await db.select().from(designs).where(mine(id, userId))
  if (!original) return null
  const copyId = newId()
  const title = `${original.title.slice(0, LIMITS.nameLength - 7)} (copy)`
  return await saveDesign(db, copyId, userId, { title, design: original.design }) ? copyId : null
}

export async function shareReplay(db: Db, userId: string, { title, run }: Pick<Replay, 'title' | 'run'>): Promise<string | null> {
  if (await countOf(db, replays, userId) >= REPLAYS_PER_USER) return null
  const id = newId()
  await db.insert(replays).values({ id, ownerId: userId, title, run })
  return id
}

export async function findReplay(db: Db, id: string): Promise<Replay | null> {
  const [row] = await db.select().from(replays).where(eq(replays.id, id))
  return row ? { title: row.title, run: row.run, savedAt: row.createdAt.getTime() } : null
}

/** Keeps the better of the old and the new result. */
export async function saveScore(db: Db, userId: string, challengeId: string, points: number): Promise<void> {
  await db.insert(challengeScores).values({ userId, challengeId, points }).onConflictDoUpdate({
    target: [challengeScores.userId, challengeScores.challengeId],
    set: { points: sql`greatest(${challengeScores.points}, excluded.points)`, updatedAt: new Date() },
  })
}

export async function bestScores(db: Db, userId: string): Promise<Record<string, number>> {
  const rows = await db.select().from(challengeScores).where(eq(challengeScores.userId, userId))
  return Object.fromEntries(rows.map((row) => [row.challengeId, row.points]))
}

/** A guest signed up: everything they made now belongs to the new account. */
export async function moveWork(db: Db, from: string, to: string): Promise<void> {
  await db.update(designs).set({ ownerId: to }).where(eq(designs.ownerId, from))
  await db.update(replays).set({ ownerId: to }).where(eq(replays.ownerId, from))
  for (const [challengeId, points] of Object.entries(await bestScores(db, from))) await saveScore(db, to, challengeId, points)
}

/** Guests are promised 30 days. Returns the designs that are gone, so that their rooms can be deleted too. */
export async function deleteOldGuests(db: Db, now = new Date()): Promise<string[]> {
  const limit = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
  const isUsed = db.select({ one: sql`1` }).from(designs).where(and(eq(designs.ownerId, user.id), sql`${designs.updatedAt} >= ${limit.toISOString()}`))
  const old = db.select({ id: user.id }).from(user).where(and(eq(user.isAnonymous, true), lt(user.createdAt, limit), notExists(isUsed)))
  const guests = (await old).map((row) => row.id)
  const gone: string[] = []
  for (const guest of guests) {
    gone.push(...(await db.select({ id: designs.id }).from(designs).where(eq(designs.ownerId, guest))).map((row) => row.id))
    await db.delete(user).where(eq(user.id, guest))
  }
  return gone
}

async function countOf(db: Db, table: typeof designs | typeof replays, userId: string): Promise<number> {
  const [row] = await db.select({ total: count() }).from(table).where(eq(table.ownerId, userId))
  return row.total
}
