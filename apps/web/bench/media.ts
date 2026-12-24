/**
 * Makes the pictures in docs/media from the production build: every main screen
 * in both themes, and the moving demo of the README.
 *
 *   pnpm build
 *   pnpm media
 */
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import type { Browser, Page } from '@playwright/test'
import sharp from 'sharp'
import { ADDRESS, pause, withProduction } from './production'

const FOLDER = join(fileURLToPath(import.meta.url), '../../../../docs/media')
const SIZE = { width: 1200, height: 750 }
type Frame = { picture: Buffer; at: number }
type Probe = { faultline: { simTime(): number } }

const untilSecond = (page: Page, second: number): Promise<unknown> =>
  page.waitForFunction((time) => (window as unknown as Probe).faultline.simTime() >= time * 1e6, second)
const component = (page: Page, name: string) => page.locator('.module', { hasText: name })
const openShop = async (page: Page): Promise<void> => {
  await page.goto(`${ADDRESS}/new?template=shop`)
  await component(page, 'Orders').waitFor()
}

const SCREENS: Record<string, (page: Page) => Promise<void>> = {
  landing: async (page) => {
    await page.goto(ADDRESS)
    // The demo breaks its database by itself.
    await component(page, 'Orders').getByText('Down').waitFor()
    await component(page, 'Shop A').getByText('Failing').waitFor()
  },
  editor: async (page) => {
    await openShop(page)
    await page.getByRole('button', { name: 'Prove it: Orders has only one server' }).click()
    await untilSecond(page, 8)
    await page.getByTestId('play').click()
  },
  challenges: async (page) => {
    await page.goto(`${ADDRESS}/challenges`)
    await page.getByRole('heading', { level: 1 }).waitFor()
  },
}

async function takeScreenshots(browser: Browser, theme: 'light' | 'dark'): Promise<void> {
  for (const [name, open] of Object.entries(SCREENS)) {
    const context = await browser.newContext({ viewport: SIZE })
    await context.addCookies([{ name: 'theme', value: theme, url: ADDRESS }])
    const page = await context.newPage()
    await open(page)
    await page.screenshot({ path: join(FOLDER, `${name}-${theme}.png`) })
    await context.close()
  }
}

/** Break a database, go back in time, fix it, and see it survive. */
async function recordDemo(browser: Browser): Promise<Frame[]> {
  const context = await browser.newContext({ viewport: SIZE })
  const page = await context.newPage()
  await openShop(page)

  const frames: Frame[] = []
  let recording = true
  const camera = (async () => {
    while (recording) {
      const at = Date.now()
      frames.push({ picture: await page.screenshot({ type: 'jpeg', quality: 90 }), at })
      await pause(Math.max(0, 100 - (Date.now() - at)))
    }
  })()

  await pause(1200)
  await page.getByRole('button', { name: 'Prove it: Orders has only one server' }).click()
  await untilSecond(page, 8)
  await page.getByTestId('play').click()
  const line = (await page.getByRole('slider', { name: 'Moment in the run' }).boundingBox())!
  const y = line.y + line.height / 2
  // Drag back to just before the database died.
  await page.mouse.move(line.x + line.width * 0.13, y)
  await page.mouse.down()
  for (let i = 0; i <= 20; i++) {
    await page.mouse.move(line.x + line.width * (0.13 - 0.085 * (i / 20)), y)
    await pause(50)
  }
  await page.mouse.up()
  await pause(700)
  await page.getByRole('button', { name: 'Add a replica that can take over' }).click()
  await page.waitForFunction(() => (window as unknown as Probe).faultline.simTime() < 2e6)
  await untilSecond(page, 14)
  recording = false
  await camera
  await context.close()

  return frames
}

/** Pictures that differ little are stored as small changes, which keeps the file small. */
async function makeGif(frames: readonly Frame[]): Promise<void> {
  const pictures = await Promise.all(frames.map(({ picture }) => sharp(picture).resize(900).png().toBuffer()))
  const delay = frames.map(({ at }, i) => (i + 1 < frames.length ? frames[i + 1].at - at : 2500))
  const { size } = await sharp(pictures, { join: { animated: true } })
    .gif({ delay, loop: 0, colours: 64, dither: 0, interFrameMaxError: 6, effort: 3 }).toFile(join(FOLDER, 'demo.gif'))
  console.log(`demo.gif: ${frames.length} pictures, ${(size / 1e6).toFixed(1)} MB`)
}

mkdirSync(FOLDER, { recursive: true })
let frames: Frame[] = []
await withProduction(async (browser) => {
  await Promise.all([takeScreenshots(browser, 'light'), takeScreenshots(browser, 'dark')])
  frames = await recordDemo(browser)
})
console.log(`Recorded after ${process.uptime().toFixed(0)} s. Making the GIF.`)
await makeGif(frames)
console.log(`Done after ${process.uptime().toFixed(0)} s`)
