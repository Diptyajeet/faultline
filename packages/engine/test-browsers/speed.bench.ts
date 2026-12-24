import { test } from '@playwright/test'
import { askWorker } from './ask-worker'

test('events a second in a Web Worker', async ({ page, browser, browserName }) => {
  const runs = [await askWorker(page, 'speed'), await askWorker(page, 'speed'), await askWorker(page, 'speed')] as number[]
  runs.sort((a, b) => a - b)
  console.log(`${browserName} ${browser.version()} worker: median ${runs[1].toLocaleString('en')} events a second (${runs.map((n) => n.toLocaleString('en')).join(' | ')})`)
})
