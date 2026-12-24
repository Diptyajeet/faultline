import { defineConfig } from 'vitest/config'

// The random tests take half a second alone, but much longer on a computer that is busy with a build.
export default defineConfig({ test: { include: ['test/**/*.test.ts'], testTimeout: 60_000 } })
