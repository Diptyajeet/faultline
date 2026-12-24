import { findChallenge, TooHeavyError } from '@faultline/challenges'
import { designSchema } from '@faultline/shared'
import { currentUser } from '@/server/auth'
import { accountsEnabled } from '@/server/config'
import { getDb } from '@/server/db'
import { saveScore } from '@/server/designs'
import { isWithinLimit, visitorAddress } from '@/server/limit'
import { readJson, refuse } from '@/server/request'
import { BusyError, scoreOnServer } from '@/server/scoring'

/** Scores a design. The browser sends only the design, never a result. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const challenge = findChallenge((await params).id)
  if (!challenge) return refuse(404, 'There is no such challenge.')
  const design = await readJson(request, designSchema)
  if (design instanceof Response) return design
  const db = accountsEnabled() ? await getDb() : null
  if (db && !await isWithinLimit(db, `score:${await visitorAddress()}`, 20, 60)) return refuse(429, 'That is a lot of attempts. Please wait a minute.')
  try {
    const score = await scoreOnServer(challenge, design)
    const user = db && await currentUser()
    if (user && score.points > 0) await saveScore(db, user.id, challenge.id, score.points)
    return Response.json(score)
  } catch (error) {
    if (error instanceof TooHeavyError) return refuse(422, 'This design is too large to score. Try fewer components or fewer retries.')
    if (error instanceof BusyError) return refuse(503, 'Many people are being scored right now. Please try again in a moment.')
    throw error
  }
}
