/**
 * What this server can offer. Without a database the landing page and the
 * single-player editor still work, and everything about accounts is hidden.
 */
export const accountsEnabled = (): boolean =>
  Boolean(process.env.BETTER_AUTH_SECRET && (process.env.DATABASE_URL || process.env.PGLITE_DIR))

export const githubEnabled = (): boolean => Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET)

/** Explanations by a language model. They are counted in the database, so they need one. */
export const aiEnabled = (): boolean => Boolean(process.env.ANTHROPIC_API_KEY) && accountsEnabled()

/** The realtime server, or null. Without it designs are saved but not shared live. */
export function realtime(): { url: string; secret: string } | null {
  const { REALTIME_URL: url, ROOM_SECRET: secret } = process.env
  return url && secret ? { url: url.replace(/\/$/, ''), secret } : null
}
