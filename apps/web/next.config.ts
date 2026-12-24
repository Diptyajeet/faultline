import type { NextConfig } from 'next'

const config: NextConfig = {
  transpilePackages: ['@faultline/engine', '@faultline/shared', '@faultline/challenges'],
  // One copy of Yjs for all server code. Two copies cannot recognise each other's objects.
  serverExternalPackages: ['yjs', '@electric-sql/pglite', 'pg'],
  // The migrations are read from disk when a local database is opened.
  outputFileTracingExcludes: { '*': ['./.data/**'] },
  poweredByHeader: false,
  // A second build, for tests, must not disturb a running development server.
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
}
export default config
