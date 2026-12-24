import { replaySchema } from '@faultline/shared'
import { currentUser } from '@/server/auth'
import { accountsEnabled } from '@/server/config'
import { getDb } from '@/server/db'
import { shareReplay } from '@/server/designs'
import { isWithinLimit } from '@/server/limit'
import { notFound, readJson, refuse } from '@/server/request'

/** Puts a replay online. Anyone with the link can watch it. */
export async function POST(request: Request): Promise<Response> {
  if (!accountsEnabled()) return notFound()
  const replay = await readJson(request, replaySchema)
  if (replay instanceof Response) return replay
  const user = await currentUser()
  if (!user) return refuse(401, 'Please try again.')
  const db = await getDb()
  if (!await isWithinLimit(db, `replay:${user.id}`, 30, 3600)) return refuse(429, 'That is a lot of replays. Please wait a while.')
  const id = await shareReplay(db, user.id, replay)
  return id ? Response.json({ id }) : refuse(409, 'You have reached the limit of shared replays.')
}
