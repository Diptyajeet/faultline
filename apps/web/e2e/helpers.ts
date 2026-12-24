import type { Page } from '@playwright/test'
import { expect, test as base } from '@playwright/test'

/** Every test also fails on console errors and uncaught exceptions. */
export const test = base.extend<{ quietConsole: void }>({
  quietConsole: [async ({ page }, use) => {
    const problems: string[] = []
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()))
    page.on('pageerror', (error) => problems.push(error.message))
    await use()
    expect(problems, 'console errors').toEqual([])
  }, { auto: true }],
})
export { expect }

export const component = (page: Page, name: string) => page.locator('.module', { hasText: name })
export const simTime = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { faultline: { simTime(): number } }).faultline.simTime() / 1e6)
export const waitForSimTime = (page: Page, seconds: number) => expect.poll(() => simTime(page)).toBeGreaterThan(seconds)
