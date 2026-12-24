import type { Design } from '@faultline/shared'
import { newId, shopDesign } from '@faultline/shared'
import { eq } from 'drizzle-orm'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import type { Db } from '@/server/db'
import { openLocalDb } from '@/server/db'
import { bestScores, deleteDesign, deleteOldGuests, duplicateDesign, findAccess, findReplay, listDesigns, moveWork, renameDesign, saveDesign, saveScore, setLinkRole, shareReplay } from '@/server/designs'
import { isWithinLimit } from '@/server/limit'
import { designs, user } from '@/server/schema'

vi.mock('next/headers', () => ({ headers: () => new Headers() }))

let db: Db
const content = { title: 'Shop', design: shopDesign }
const person = async (values: Partial<typeof user.$inferInsert> = {}): Promise<string> => {
  const id = newId()
  await db.insert(user).values({ id, name: 'Someone', email: `${id}@example.test`, ...values })
  return id
}
beforeAll(async () => {
  db = await openLocalDb('memory://')
}, 60_000)

test('a challenge keeps the best score, also when a guest signs up', async () => {
  const [guest, account] = [await person({ isAnonymous: true }), await person()]
  await saveScore(db, guest, 'one-database', 80)
  await saveScore(db, guest, 'one-database', 40)
  await saveScore(db, guest, 'ten-times', 30)
  await saveScore(db, account, 'ten-times', 90)
  await moveWork(db, guest, account)
  expect(await bestScores(db, account)).toEqual({ 'one-database': 80, 'ten-times': 90 })
})

describe('permissions', () => {
  test('a new design is private: others get the same answer as for one that does not exist', async () => {
    const [owner, other] = [await person(), await person()]
    const id = newId()
    expect(await saveDesign(db, id, owner, content)).toBe(true)
    expect((await findAccess(db, id, owner))?.role).toBe('owner')
    expect(await findAccess(db, id, other)).toBeNull()
    expect(await findAccess(db, id, null)).toBeNull()
    expect(await findAccess(db, newId(), other)).toBeNull()
  })

  test('the link gives exactly the chosen role', async () => {
    const [owner, other] = [await person(), await person()]
    const id = newId()
    await saveDesign(db, id, owner, content)
    await setLinkRole(db, id, owner, 'viewer')
    expect((await findAccess(db, id, null))?.role).toBe('viewer')
    expect(await saveDesign(db, id, other, { ...content, title: 'Changed' })).toBe(false)
    await setLinkRole(db, id, owner, 'editor')
    expect(await saveDesign(db, id, null, { ...content, title: 'Changed' })).toBe(true)
    expect((await findAccess(db, id, owner))?.row.title).toBe('Changed')
    await setLinkRole(db, id, owner, 'none')
    expect(await findAccess(db, id, other)).toBeNull()
  })

  test('only the owner can rename, share, duplicate or delete', async () => {
    const [owner, other] = [await person(), await person()]
    const id = newId()
    await saveDesign(db, id, owner, content)
    await setLinkRole(db, id, owner, 'editor')
    expect(await renameDesign(db, id, other, 'Mine')).toBe(false)
    expect(await setLinkRole(db, id, other, 'none')).toBe(false)
    expect(await duplicateDesign(db, id, other)).toBeNull()
    expect(await deleteDesign(db, id, other)).toBe(false)
    expect(await deleteDesign(db, id, owner)).toBe(true)
    expect(await findAccess(db, id, owner)).toBeNull()
  })

  test('nobody can take over the id of a private design', async () => {
    const [owner, other] = [await person(), await person()]
    const id = newId()
    await saveDesign(db, id, owner, content)
    expect(await saveDesign(db, id, other, { title: 'Stolen', design: { nodes: [], edges: [] } as Design })).toBe(false)
    expect((await findAccess(db, id, owner))?.row.title).toBe('Shop')
    expect(await saveDesign(db, newId(), null, content)).toBe(false)
  })
})

test('a copy is private and belongs to the same person', async () => {
  const owner = await person()
  const id = newId()
  await saveDesign(db, id, owner, content)
  await setLinkRole(db, id, owner, 'editor')
  const copy = await duplicateDesign(db, id, owner)
  expect((await findAccess(db, copy!, owner))?.row).toMatchObject({ title: 'Shop (copy)', linkRole: 'none', design: shopDesign })
  expect((await listDesigns(db, owner)).map((row) => row.id)).toEqual([copy, id])
})

test('the work of a guest moves to their account', async () => {
  const [guest, account] = [await person({ isAnonymous: true }), await person()]
  const id = newId()
  await saveDesign(db, id, guest, content)
  const run = { runId: 'r', engineVersion: '1.0.0', seed: 1, design: shopDesign, faults: [], playback: { playing: false, speed: 1, simTime: 0, serverTime: 0 } }
  const replay = await shareReplay(db, guest, { title: 'Run', run })
  await moveWork(db, guest, account)
  await db.delete(user).where(eq(user.id, guest))
  expect((await findAccess(db, id, account))?.role).toBe('owner')
  expect(await findReplay(db, replay!)).toMatchObject({ title: 'Run', run })
})

test('only guests who were quiet for 30 days are deleted', async () => {
  const old = new Date(Date.now() - 40 * 24 * 3600 * 1000)
  const [quiet, active, account] = [await person({ isAnonymous: true, createdAt: old }), await person({ isAnonymous: true, createdAt: old }), await person({ createdAt: old })]
  const ids = [newId(), newId(), newId()]
  await Promise.all([quiet, active, account].map((owner, i) => saveDesign(db, ids[i], owner, content)))
  await db.update(designs).set({ updatedAt: old }).where(eq(designs.id, ids[0]))
  await db.update(designs).set({ updatedAt: old }).where(eq(designs.id, ids[2]))
  expect(await deleteOldGuests(db)).toEqual([ids[0]])
  expect(await findAccess(db, ids[0], quiet)).toBeNull()
  expect((await findAccess(db, ids[1], active))?.role).toBe('owner')
  expect((await findAccess(db, ids[2], account))?.role).toBe('owner')
})

test('requests are counted for each key and window', async () => {
  const answers: boolean[] = []
  for (let i = 0; i < 4; i++) answers.push(await isWithinLimit(db, 'a', 3, 60))
  expect(answers).toEqual([true, true, true, false])
  expect(await isWithinLimit(db, 'b', 3, 60)).toBe(true)
  expect(await isWithinLimit(db, 'c', 1, 0)).toBe(true)
  await vi.waitFor(async () => expect(await isWithinLimit(db, 'c', 1, 0)).toBe(true))
})
