import { defineConfig, devices } from '@playwright/test'

const port = Number(process.env.E2E_PORT ?? 3310)
/** End-to-end tests run against the production build. */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'line',
  use: { baseURL: `http://localhost:${port}`, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1360, height: 850 } } }],
  // The web app and the realtime server, with an empty database in memory.
  webServer: { command: `node ../../scripts/dev.mjs --production --memory --port=${port} --realtime-port=${port + 1}`, url: `http://localhost:${port}`, reuseExistingServer: false, timeout: 60_000,
    // Tests must never cost money, even if this computer has a key.
    env: { ANTHROPIC_API_KEY: '' } },
})
