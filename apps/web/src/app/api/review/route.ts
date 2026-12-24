import Anthropic from '@anthropic-ai/sdk'
import { designSchema } from '@faultline/shared'
import { connection } from 'next/server'
import { askForReview, NoAnswerError } from '@/server/ai-review'
import { aiEnabled } from '@/server/config'
import { getDb } from '@/server/db'
import { isWithinLimit, visitorAddress } from '@/server/limit'
import { readJson, refuse } from '@/server/request'

export const maxDuration = 100

/** Tells the editor whether to offer explanations at all. */
export async function GET(): Promise<Response> {
  await connection()
  return Response.json({ enabled: aiEnabled() })
}

/** Every answer costs the owner of this server money, so there is a limit for each visitor and one for all. */
export async function POST(request: Request): Promise<Response> {
  if (!aiEnabled()) return refuse(404, 'Explanations are not available here.')
  const design = await readJson(request, designSchema)
  if (design instanceof Response) return design
  const db = await getDb()
  if (!await isWithinLimit(db, `ai:${await visitorAddress()}`, 10, 3600)) return refuse(429, 'You have asked for many explanations. Please try again in an hour.')
  if (!await isWithinLimit(db, 'ai:everyone', 200, 24 * 3600)) return refuse(429, 'All explanations for today are used up. Please come back tomorrow.')
  try {
    return Response.json(await askForReview(design))
  } catch (error) {
    if (!(error instanceof NoAnswerError || error instanceof Anthropic.APIError)) throw error
    console.warn(`No explanation: ${error.message}`)
    return refuse(502, 'There is no explanation right now. Please try again later.')
  }
}
