import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { testTimeout: 60_000 },
  plugins: [cloudflareTest({
    wrangler: { configPath: './wrangler.jsonc' },
    miniflare: { bindings: { ROOM_SECRET: 'only-for-tests', ALLOWED_ORIGINS: 'https://app.test' } },
  })],
})
