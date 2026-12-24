import { spawn } from 'node:child_process'
import { chromium } from '@playwright/test'
import type { Browser } from '@playwright/test'
import { stopTree } from '../../../scripts/stop.mjs'

const PORT = 3510
export const ADDRESS = `http://localhost:${PORT}`
export const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Starts the result of "pnpm build" with an empty database and a browser, and stops both at the end. */
export async function withProduction(work: (browser: Browser) => Promise<void>): Promise<void> {
  // The real graphics processor, and not the slow software replacement that browsers use without a window.
  const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])] })
  const server = spawn(process.execPath, ['../../scripts/dev.mjs', '--production', '--memory', `--port=${PORT}`, `--realtime-port=${PORT + 1}`], { stdio: ['ignore', 'ignore', 'inherit'] })
  try {
    const end = Date.now() + 60_000
    while (!(await fetch(ADDRESS).then((response) => response.ok, () => false))) {
      if (Date.now() > end) throw new Error('The server did not start. Did you run "pnpm build"?')
      await pause(200)
    }
    await work(browser)
  } finally {
    await browser.close()
    stopTree(server)
  }
}
