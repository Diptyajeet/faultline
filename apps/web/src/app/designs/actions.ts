'use server'
import { idSchema, nameSchema } from '@faultline/shared'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { currentUser } from '@/server/auth'
import { getDb } from '@/server/db'
import * as store from '@/server/designs'
import { deleteRoom, recheckRoles, renameRoom } from '@/server/rooms'

/** Actions are public addresses like any other, so each one checks its input and the person itself. */
async function owner(): Promise<string | null> {
  return (await currentUser())?.id ?? null
}

export async function renameDesign(id: unknown, title: unknown): Promise<boolean> {
  const input = z.tuple([idSchema, nameSchema]).safeParse([id, title])
  const user = await owner()
  if (!input.success || !user) return false
  const done = await store.renameDesign(await getDb(), input.data[0], user, input.data[1])
  if (done) await renameRoom(...input.data)
  revalidatePath('/designs')
  return done
}

export async function duplicateDesign(id: unknown): Promise<boolean> {
  const input = idSchema.safeParse(id)
  const user = await owner()
  if (!input.success || !user) return false
  const copy = await store.duplicateDesign(await getDb(), input.data, user)
  revalidatePath('/designs')
  return copy !== null
}

export async function deleteDesign(id: unknown): Promise<boolean> {
  const input = idSchema.safeParse(id)
  const user = await owner()
  if (!input.success || !user) return false
  const done = await store.deleteDesign(await getDb(), input.data, user)
  if (done) await deleteRoom(input.data)
  revalidatePath('/designs')
  return done
}

export async function setLinkRole(id: unknown, role: unknown): Promise<boolean> {
  const input = z.tuple([idSchema, z.enum(['none', 'viewer', 'editor'])]).safeParse([id, role])
  const user = await owner()
  if (!input.success || !user) return false
  const done = await store.setLinkRole(await getDb(), input.data[0], user, input.data[1])
  if (done) await recheckRoles(input.data[0])
  return done
}
