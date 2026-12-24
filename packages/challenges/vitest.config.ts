import { defineConfig } from 'vitest/config'

// Scoring simulates five long runs, which takes several seconds on a busy computer.
export default defineConfig({ test: { include: ['test/**/*.test.ts'], testTimeout: 60_000 } })
