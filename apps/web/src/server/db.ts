import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core'
import * as schema from './schema'

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>

/** Kept on the global object, so that hot reloading does not open a second database. */
const holder = globalThis as unknown as { faultlineDb?: Promise<Db> }
export const getDb = (): Promise<Db> => (holder.faultlineDb ??= open())

async function open(): Promise<Db> {
  if (process.env.DATABASE_URL) {
    const { drizzle } = await import('drizzle-orm/node-postgres')
    return drizzle(process.env.DATABASE_URL, { schema }) as unknown as Db
  }
  return openLocalDb(process.env.PGLITE_DIR!)
}

/** Postgres inside this process, for local work and tests. Its tables are created by the same migrations. */
export async function openLocalDb(folder: string): Promise<Db> {
  const [{ PGlite }, { drizzle }, { migrate }] = await Promise.all([
    import('@electric-sql/pglite'), import('drizzle-orm/pglite'), import('drizzle-orm/pglite/migrator'),
  ])
  if (!folder.includes('://')) mkdirSync(folder, { recursive: true })
  const db = drizzle(new PGlite(folder), { schema })
  await migrate(db, { migrationsFolder: join(process.cwd(), 'drizzle') })
  return db as unknown as Db
}
