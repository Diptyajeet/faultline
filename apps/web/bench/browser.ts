/**
 * Measures the targets that need a real browser, against the production build.
 *
 *   pnpm build
 *   pnpm bench:browser            drawing, scrubbing and the landing page, about a minute
 *   pnpm bench:browser memory     ten real minutes of running
 */
import { spawn } from 'node:child_process'
import { cpus } from 'node:os'
import { chromium } from '@playwright/test'
import type { Browser, Page } from '@playwright/test'
import { makeEdge, makeNode } from '@faultline/engine'
import type { Design } from '@faultline/shared'
import { stopTree } from '../../../scripts/stop.mjs'

const PORT = 3510
const ADDRESS = `http://localhost:${PORT}`
type Probe = { faultline: { simTime(): number; dots(): number; computedUntil(): number } }

const sorted = (values: number[]): number[] => [...values].sort((a, b) => a - b)
const share = (values: number[], part: number): number => sorted(values)[Math.min(values.length - 1, Math.floor(values.length * part))]
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const SECOND = 1_000_000

/**
 * Fifty components: ten equal chains of source, two services, cache and
 * database. With 225 requests a second on each of the 40 wires, about 2000
 * dots are visible.
 */
function largeDesign(): Design {
  const chains = Array.from({ length: 10 }, (_, i) => i)
  return {
    nodes: chains.flatMap((i) => [
      { ...makeNode(`users${i}`, 'source', { requestsPerSecond: 225 }), x: 0, y: i * 90 },
      { ...makeNode(`web${i}`, 'service', { instances: 2, concurrency: 32, serviceTimeMs: 10 }), x: 240, y: i * 90 },
      { ...makeNode(`api${i}`, 'service', { instances: 2, concurrency: 32, serviceTimeMs: 10 }), x: 480, y: i * 90 },
      { ...makeNode(`cache${i}`, 'cache', { hitRate: 0 }), x: 720, y: i * 90 },
      { ...makeNode(`db${i}`, 'database', { connectionLimit: 60 }), x: 960, y: i * 90 },
    ]),
    edges: chains.flatMap((i) => [makeEdge(`users${i}`, `web${i}`), makeEdge(`web${i}`, `api${i}`), makeEdge(`api${i}`, `cache${i}`), makeEdge(`cache${i}`, `db${i}`)]),
  }
}

/** tsx marks named functions with a helper that does not exist inside the page. */
const allowNames = (page: Page): Promise<unknown> => page.addInitScript('globalThis.__name = (value) => value')

async function openLarge(browser: Browser): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } })
  await allowNames(page)
  await page.goto(`${ADDRESS}/new`)
  await page.getByTestId('play').waitFor()
  await page.evaluate((design) => localStorage.setItem('faultline-clipboard', JSON.stringify(design)), largeDesign())
  await page.keyboard.press('Control+v')
  await page.locator('.module').nth(49).waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.react-flow__pane').click({ position: { x: 10, y: 10 } })
  await page.keyboard.press('f')
  return page
}

async function drawing(browser: Browser): Promise<void> {
  const page = await openLarge(browser)
  const gpu = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl')
    const info = gl?.getExtension('WEBGL_debug_renderer_info')
    return gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'no WebGL'
  })
  await page.getByTestId('play').click()
  await page.waitForFunction(() => (window as unknown as Probe).faultline.simTime() > 3e6)
  const { gaps, dots } = await page.evaluate(() => new Promise<{ gaps: number[]; dots: number[] }>((resolve) => {
    const gaps: number[] = []
    const dots: number[] = []
    let last = performance.now()
    const end = last + 10_000
    const step = (now: number): void => {
      gaps.push(now - last)
      dots.push((window as unknown as Probe).faultline.dots())
      last = now
      if (now < end) requestAnimationFrame(step)
      else resolve({ gaps: gaps.slice(1), dots })
    }
    requestAnimationFrame(step)
  }))
  const mean = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length
  console.log(`Drawing 50 components: ${(1000 / mean).toFixed(1)} frames a second, slowest 1% above ${share(gaps, 0.99).toFixed(1)} ms, median ${share(dots, 0.5)} dots, ${gpu}`)
  await page.close()
}

async function scrubbing(browser: Browser): Promise<void> {
  const page = await openLarge(browser)
  await page.getByTestId('play').click()
  await page.getByLabel('Speed').selectOption('8')
  // Moving to the end makes the worker calculate the whole run.
  const strip = page.getByRole('slider', { name: 'Moment in the run' })
  await strip.focus()
  const wantedLength = 600 * SECOND
  while (await page.evaluate(() => (window as unknown as Probe).faultline.simTime()) < wantedLength) {
    await page.keyboard.press('PageUp')
  }
  await page.waitForFunction((length) => (window as unknown as Probe).faultline.computedUntil() >= length, wantedLength)
  await page.evaluate(() => {
    const times: number[] = []
    Object.assign(window, { scrubTimes: times })
    window.addEventListener('pointerdown', (event) => {
      const before = (window as unknown as Probe).faultline.simTime()
      const look = (): void => {
        if ((window as unknown as Probe).faultline.simTime() === before) return void requestAnimationFrame(look)
        // One more frame, so that the new picture is really on the screen.
        requestAnimationFrame(() => times.push(performance.now() - event.timeStamp))
      }
      requestAnimationFrame(look)
    }, { capture: true })
  })
  const box = (await strip.boundingBox())!
  for (let i = 0; i < 60; i++) {
    // Far jumps in both directions, spread over the whole run.
    await page.mouse.click(box.x + box.width * (0.03 + 0.62 * ((i * 0.618) % 1)), box.y + box.height / 2)
    await page.waitForFunction((count) => (window as unknown as { scrubTimes: number[] }).scrubTimes.length > count, i)
  }
  const times = await page.evaluate(() => (window as unknown as { scrubTimes: number[] }).scrubTimes)
  console.log(`Scrubbing in a run of 10 minutes with 50 components: median ${share(times, 0.5).toFixed(0)} ms, p95 ${share(times, 0.95).toFixed(0)} ms, slowest ${Math.max(...times).toFixed(0)} ms`)
  await page.close()
}

/** A phone with a processor four times slower than this one and a slow 4G connection, like Lighthouse uses. */
async function landing(browser: Browser): Promise<void> {
  const results: { lcp: number; cls: number }[] = []
  for (let i = 0; i < 5; i++) {
    const context = await browser.newContext({ viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true })
    const page = await context.newPage()
    await allowNames(page)
    const devtools = await context.newCDPSession(page)
    await devtools.send('Network.enable')
    await devtools.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 })
    await devtools.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await page.addInitScript(() => {
      const seen = { lcp: 0, cls: 0 }
      Object.assign(window, { seen })
      new PerformanceObserver((list) => list.getEntries().forEach((entry) => (seen.lcp = entry.startTime))).observe({ type: 'largest-contentful-paint', buffered: true })
      new PerformanceObserver((list) => (list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]).forEach((entry) => {
        if (!entry.hadRecentInput) seen.cls += entry.value
      })).observe({ type: 'layout-shift', buffered: true })
    })
    await page.goto(ADDRESS)
    // The demo loads after the text. Its arrival must not move anything.
    await page.locator('.module').first().waitFor()
    await pause(2500)
    results.push(await page.evaluate(() => (window as unknown as { seen: { lcp: number; cls: number } }).seen))
    await context.close()
  }
  console.log(`Landing page on a slowed-down phone, median of 5: LCP ${(share(results.map((r) => r.lcp), 0.5) / 1000).toFixed(2)} s, CLS ${share(results.map((r) => r.cls), 0.5).toFixed(3)}`)
}

async function memory(browser: Browser): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } })
  await page.goto(`${ADDRESS}/new?template=shop`)
  await page.getByTestId('play').click()
  const devtools = await page.context().newCDPSession(page)
  await devtools.send('Performance.enable')
  const samples: number[] = []
  for (let minute = 1; minute <= 10; minute++) {
    await pause(60_000)
    await devtools.send('HeapProfiler.collectGarbage')
    const { metrics } = await devtools.send('Performance.getMetrics')
    samples.push(metrics.find((metric) => metric.name === 'JSHeapUsedSize')!.value / 1e6)
    console.log(`Minute ${minute}: ${samples.at(-1)!.toFixed(1)} MB`)
  }
  const simulated = await page.evaluate(() => (window as unknown as Probe).faultline.simTime() / 1e6)
  console.log(`Editor memory in ${simulated.toFixed(0)} simulated seconds: ${samples[0].toFixed(1)} MB after 1 minute, ${samples[4].toFixed(1)} MB after 5, ${samples[9].toFixed(1)} MB after 10`)
}

// The real graphics processor, and not the slow software replacement that browsers use without a window.
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])] })
const server = spawn(process.execPath, ['../../scripts/dev.mjs', '--production', '--memory', `--port=${PORT}`, `--realtime-port=${PORT + 1}`], { stdio: ['ignore', 'ignore', 'inherit'] })
try {
  const end = Date.now() + 60_000
  while (!(await fetch(ADDRESS).then((response) => response.ok, () => false))) {
    if (Date.now() > end) throw new Error('The server did not start. Did you run "pnpm build"?')
    await pause(200)
  }
  console.log(`${cpus()[0].model.trim()}, Chromium ${browser.version()}, ${new Date().toISOString().slice(0, 10)}`)
  const parts: Record<string, (browser: Browser) => Promise<void>> = { drawing, scrubbing, landing, memory }
  const chosen = process.argv.slice(2)
  for (const name of chosen.length > 0 ? chosen : ['drawing', 'scrubbing', 'landing']) await parts[name](browser)
} finally {
  await browser.close()
  stopTree(server)
}
