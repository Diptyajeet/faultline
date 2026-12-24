import { idSchema } from '@faultline/shared'
import { z } from 'zod'
import { currentUser } from '@/server/auth'
import { accountsEnabled } from '@/server/config'
import { getDb } from '@/server/db'
import { findAccess } from '@/server/designs'
import { isWithinLimit, visitorAddress } from '@/server/limit'
import { notFound, readJson, refuse } from '@/server/request'
import { roomPass } from '@/server/rooms'

/** Somebody without an account brings a random id, so that they stay one person when they reconnect. */
const body = z.strictObject({ guest: z.string().regex(/^[A-Za-z0-9_-]{12}$/) })

/** Gives a pass for the room of a design: a role and a token that is valid for two minutes. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params
  if (!accountsEnabled() || !idSchema.safeParse(id).success) return notFound()
  const visitor = await readJson(request, body)
  if (visitor instanceof Response) return visitor
  const db = await getDb()
  if (!await isWithinLimit(db, `access:${await visitorAddress()}`, 120, 60)) return refuse(429, 'Too many attempts. Please wait a moment.')
  const user = await currentUser()
  const access = await findAccess(db, id, user?.id ?? null)
  if (!access) return notFound()
  const digits = [...visitor.guest].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 9000, 0)
  const person = user ? { id: user.id, name: user.name.slice(0, 40) } : { id: `guest:${visitor.guest}`, name: `Guest ${1000 + digits}` }
  return Response.json({ role: access.role, linkRole: access.row.linkRole, person, room: await roomPass(id, access.role, person) })
}
