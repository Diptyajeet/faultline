import path from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@': path.join(import.meta.dirname, 'src') } },
  test: { include: ['test/**/*.test.ts'], maxWorkers: 4, testTimeout: 30_000 },
})
