import type { Browser, Page } from '@playwright/test'
import { expect, test as base } from '@playwright/test'

const randomAddress = (): string => [10, 1, 2, 3].map((first, i) => (i === 0 ? first : Math.floor(Math.random() * 250))).join('.')

/** The browser itself reports refused requests. Tests check what the page says about them. */
const isExpected = (text: string): boolean => /responded with a status of (401|404|429)|ERR_INTERNET_DISCONNECTED/.test(text)

/** Every test also fails on console errors and uncaught exceptions. */
export const test = base.extend<{ quietConsole: void }>({
  // Limits are counted by address, so each visitor gets their own.
  // eslint-disable-next-line no-empty-pattern -- Playwright wants a pattern here
  extraHTTPHeaders: async ({}, use) => use({ 'x-forwarded-for': randomAddress() }),
  quietConsole: [async ({ page }, use) => {
    const problems: string[] = []
    page.on('console', (message) => message.type() === 'error' && !isExpected(message.text()) && problems.push(message.text()))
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

/** A second person, in a browser of their own that shares nothing with the first. */
export async function anotherVisitor(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': randomAddress() } })
  return context.newPage()
}

export const hashAt = (page: Page, seconds: number): Promise<string> =>
  page.evaluate((time) => (window as unknown as { faultline: { hashAt(time: number): Promise<string> } }).faultline.hashAt(time), seconds * 1e6)

/** Shares the open design and gives back its link. */
export async function share(page: Page, choice: 'watch' | 'edit' | 'Only me'): Promise<string> {
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  const option = page.getByRole('radio', { name: choice })
  await option.click()
  await expect(option).toBeChecked()
  if (choice !== 'Only me') await expect(page.getByLabel('Link to this design')).toBeVisible()
  await page.keyboard.press('Escape')
  return page.url().split('?')[0]
}
