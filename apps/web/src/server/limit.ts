import { sql } from 'drizzle-orm'
import { headers } from 'next/headers'
import type { Db } from './db'
import { requestCounts } from './schema'

/** Counts a request and says whether it is still within the limit for this window of time. */
export async function isWithinLimit(db: Db, key: string, most: number, seconds: number): Promise<boolean> {
  const resetAt = sql`now() + make_interval(secs => ${seconds})`
  const [row] = await db.insert(requestCounts).values({ key, count: 1, resetAt }).onConflictDoUpdate({
    target: requestCounts.key,
    set: {
      count: sql`case when ${requestCounts.resetAt} < now() then 1 else ${requestCounts.count} + 1 end`,
      resetAt: sql`case when ${requestCounts.resetAt} < now() then ${resetAt} else ${requestCounts.resetAt} end`,
    },
  }).returning({ count: requestCounts.count })
  // Old counters are of no use to anyone.
  if (Math.random() < 0.01) await db.delete(requestCounts).where(sql`${requestCounts.resetAt} < now()`)
  return row.count <= most
}

/** The hosting platform sets this header itself, so visitors cannot choose their own. */
export async function visitorAddress(): Promise<string> {
  return (await headers()).get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown'
}
