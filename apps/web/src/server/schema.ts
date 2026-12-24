import type { Design, Role, RunRecord } from '@faultline/shared'
import { bigint, boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core'

const moment = (name: string) => timestamp(name, { withTimezone: true })
const createdAt = () => moment('created_at').notNull().defaultNow()
const updatedAt = () => moment('updated_at').notNull().defaultNow()

// --- Better Auth. The property names are the ones it expects. ----------------------

export const user = pgTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  /** A guest who shared something. Deleted when they sign up, or after 30 quiet days. */
  isAnonymous: boolean('is_anonymous').default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})
const owner = (name: string) => text(name).notNull().references(() => user.id, { onDelete: 'cascade' })

export const session = pgTable('sessions', {
  id: text('id').primaryKey(),
  token: text('token').notNull().unique(),
  expiresAt: moment('expires_at').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: owner('user_id'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [index('sessions_user').on(table.userId)])

export const account = pgTable('accounts', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: owner('user_id'),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: moment('access_token_expires_at'),
  refreshTokenExpiresAt: moment('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [index('accounts_user').on(table.userId)])

export const verification = pgTable('verifications', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: moment('expires_at').notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [index('verifications_identifier').on(table.identifier)])

export const rateLimit = pgTable('auth_rate_limits', {
  id: text('id').primaryKey(),
  key: text('key').notNull().unique(),
  count: integer('count').notNull(),
  lastRequest: bigint('last_request', { mode: 'number' }).notNull(),
})

// --- Faultline -------------------------------------------------------------------

export type LinkRole = Exclude<Role, 'owner'> | 'none'

/**
 * A copy of each design, for the dashboard and as a backup. While people work,
 * the room's document is ahead of it by a second or two.
 */
export const designs = pgTable('designs', {
  id: text('id').primaryKey(),
  ownerId: owner('owner_id'),
  title: text('title').notNull(),
  design: jsonb('design').$type<Design>().notNull(),
  /** The Yjs document of this version. Null for copies that nobody has opened yet, and for very large ones. */
  document: text('document'),
  /** What anyone who has the link may do. */
  linkRole: text('link_role').$type<LinkRole>().notNull().default('none'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [index('designs_owner').on(table.ownerId, table.updatedAt)])

/** Anyone with the link can watch a shared replay. */
export const replays = pgTable('replays', {
  id: text('id').primaryKey(),
  ownerId: owner('owner_id'),
  title: text('title').notNull(),
  run: jsonb('run').$type<RunRecord>().notNull(),
  createdAt: createdAt(),
}, (table) => [index('replays_owner').on(table.ownerId)])

/** The best result of each person in each challenge, always calculated by the server. */
export const challengeScores = pgTable('challenge_scores', {
  userId: owner('user_id'),
  challengeId: text('challenge_id').notNull(),
  points: integer('points').notNull(),
  updatedAt: updatedAt(),
}, (table) => [primaryKey({ columns: [table.userId, table.challengeId] })])

export const requestCounts = pgTable('request_counts', {
  key: text('key').primaryKey(),
  count: integer('count').notNull(),
  resetAt: moment('reset_at').notNull(),
})
