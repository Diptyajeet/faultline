import type { z } from 'zod'

export const refuse = (status: number, message: string): Response => Response.json({ message }, { status })
export const notFound = (): Response => refuse(404, 'There is no such design, or it is private.')

const MOST_BYTES = 400_000

/**
 * Reads the JSON body of a request from our own pages. Browsers send
 * Sec-Fetch-Site or Origin with every such request, so another website cannot
 * use a visitor's cookies here.
 */
export async function readJson<T>(request: Request, schema: z.ZodType<T>): Promise<T | Response> {
  const site = request.headers.get('sec-fetch-site')
  const origin = request.headers.get('origin')
  const isOurs = site ? site === 'same-origin' : origin !== null && new URL(origin).host === request.headers.get('host')
  if (!isOurs) return refuse(403, 'This request came from another website.')
  const text = await request.text()
  if (text.length > MOST_BYTES) return refuse(413, 'This is too large.')
  try {
    const result = schema.safeParse(JSON.parse(text))
    return result.success ? result.data : refuse(400, 'This data is not valid.')
  } catch {
    return refuse(400, 'This data is not valid.')
  }
}
