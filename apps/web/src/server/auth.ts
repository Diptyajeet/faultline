import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { nextCookies } from 'better-auth/next-js'
import { anonymous } from 'better-auth/plugins'
import { headers } from 'next/headers'
import { cache } from 'react'
import { accountsEnabled, githubEnabled } from './config'
import type { Db } from './db'
import { getDb } from './db'
import { moveWork } from './designs'
import * as schema from './schema'

const createAuth = (db: Db) => betterAuth({
  baseURL: process.env.BETTER_AUTH_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined),
  database: drizzleAdapter(db, { provider: 'pg', schema }),
  emailAndPassword: { enabled: true, minPasswordLength: 10 },
  socialProviders: githubEnabled() ? { github: { clientId: process.env.GITHUB_CLIENT_ID!, clientSecret: process.env.GITHUB_CLIENT_SECRET! } } : {},
  // Counted in the database, because every serverless instance has its own memory.
  rateLimit: { enabled: process.env.NODE_ENV === 'production', storage: 'database' },
  telemetry: { enabled: false },
  plugins: [
    // A guest who shares something becomes an anonymous user. Signing up moves their work.
    anonymous({
      generateName: () => `Guest ${1000 + Math.floor(Math.random() * 9000)}`,
      onLinkAccount: ({ anonymousUser, newUser }) => moveWork(db, anonymousUser.user.id, newUser.user.id),
    }),
    nextCookies(),
  ],
})
type Auth = ReturnType<typeof createAuth>

const holder = globalThis as unknown as { faultlineAuth?: Promise<Auth> }
export const getAuth = (): Promise<Auth> => (holder.faultlineAuth ??= getDb().then(createAuth))

export type Visitor = { id: string; name: string; isGuest: boolean }

/** The person making this request, or null. Asked at most once for each request. */
export const currentUser = cache(async (): Promise<Visitor | null> => {
  if (!accountsEnabled()) return null
  const session = await (await getAuth()).api.getSession({ headers: await headers() })
  return session && { id: session.user.id, name: session.user.name, isGuest: session.user.isAnonymous ?? false }
})
