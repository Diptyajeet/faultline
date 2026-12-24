import { defineConfig } from '@playwright/test'

const benchmark = process.env.BENCH === '1'
export default defineConfig({
  testDir: 'test-browsers',
  testMatch: benchmark ? '*.bench.ts' : '*.spec.ts',
  workers: benchmark ? 1 : 3,
  fullyParallel: true,
  reporter: 'line',
  projects: (benchmark ? ['chromium'] : ['chromium', 'firefox', 'webkit']).map((name) => ({ name, use: { browserName: name as 'chromium' } })),
})
