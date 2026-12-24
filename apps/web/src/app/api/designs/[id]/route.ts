import { designSchema, idSchema, nameSchema } from '@faultline/shared'
import { after } from 'next/server'
import { z } from 'zod'
import { currentUser } from '@/server/auth'
import { accountsEnabled } from '@/server/config'
import { getDb } from '@/server/db'
import { deleteDesign, deleteOldGuests, saveDesign } from '@/server/designs'
import { isWithinLimit, visitorAddress } from '@/server/limit'
import { notFound, readJson, refuse } from '@/server/request'
import { deleteRoom } from '@/server/rooms'

const body = z.strictObject({ title: nameSchema, design: designSchema, document: z.base64().nullable() })

/** Saves a design. The first time, it is created and belongs to whoever saves it. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params
  if (!accountsEnabled() || !idSchema.safeParse(id).success) return notFound()
  const content = await readJson(request, body)
  if (content instanceof Response) return content
  const [db, user] = [await getDb(), await currentUser()]
  if (!await isWithinLimit(db, `save:${user?.id ?? await visitorAddress()}`, 120, 60)) return refuse(429, 'Too many changes at once. Please wait a moment.')
  if (!await saveDesign(db, id, user?.id ?? null, content)) return notFound()
  if (user?.isGuest) after(async () => {
    for (const room of await deleteOldGuests(db)) await deleteRoom(room)
  })
  return Response.json({ saved: true })
}

/** For guests, whose dashboard lives in the browser. Accounts use the action in app/designs. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params
  if (request.headers.get('sec-fetch-site') !== 'same-origin') return refuse(403, 'This request came from another website.')
  const user = await currentUser()
  if (!user || !idSchema.safeParse(id).success || !await deleteDesign(await getDb(), id, user.id)) return notFound()
  await deleteRoom(id)
  return Response.json({ deleted: true })
}
