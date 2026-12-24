import { defineConfig } from 'drizzle-kit'

/** "pnpm db:generate" writes a migration after a change to schema.ts. "pnpm db:migrate" applies them to DATABASE_URL. */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/server/schema.ts',
  out: './drizzle',
  dbCredentials: { url: process.env.DATABASE_URL ?? '' },
})
