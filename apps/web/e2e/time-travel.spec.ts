import type { Page } from '@playwright/test'
import { component, expect, simTime, test, waitForSimTime } from './helpers'

const hashAt = (page: Page, seconds: number): Promise<string> =>
  page.evaluate((time) => (window as unknown as { faultline: { hashAt(time: number): Promise<string> } }).faultline.hashAt(time), seconds * 1e6)

/** What a person sees at the shown moment: the numbers and the state of every component. */
const picture = async (page: Page): Promise<string> => {
  const states = await page.locator('.module').evaluateAll((all) => all.map((each) => each.getAttribute('data-status')).join())
  return `${await page.getByTestId('time').textContent()} ${await page.getByTestId('readouts').textContent()} ${states}`
}

test('scrubbing back and forth always shows the same state for the same moment', async ({ page }) => {
  await page.goto('/new?template=shop')
  await page.getByTestId('play').click()
  await waitForSimTime(page, 1)
  await component(page, 'Orders').click()
  await page.getByRole('button', { name: 'Kill it' }).click()
  await waitForSimTime(page, 5)
  await page.getByTestId('play').click()

  const slider = page.getByRole('slider', { name: 'Moment in the run' })
  await slider.focus()
  await page.keyboard.press('Home')
  const moments = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]
  const forwards: string[] = []
  for (const moment of moments) {
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => simTime(page)).toBe(moment)
    forwards.push(`${await hashAt(page, moment)} ${await picture(page)}`)
  }
  expect(new Set(forwards).size).toBe(moments.length)
  const backwards: string[] = [forwards.at(-1)!]
  for (const moment of moments.slice(0, -1).reverse()) {
    await page.keyboard.press('ArrowLeft')
    await expect.poll(() => simTime(page)).toBe(moment)
    backwards.unshift(`${await hashAt(page, moment)} ${await picture(page)}`)
  }
  expect(backwards).toEqual(forwards)
})

test('a fault in the past changes the future and leaves the past alone', async ({ page }) => {
  await page.goto('/new?template=shop')
  await page.getByTestId('play').click()
  await waitForSimTime(page, 4)
  await page.getByTestId('play').click()
  const [early, late] = [await hashAt(page, 1), await hashAt(page, 3)]
  const slider = page.getByRole('slider', { name: 'Moment in the run' })
  await slider.focus()
  await page.keyboard.press('Home')
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight')
  await component(page, 'Orders').click()
  await page.getByRole('button', { name: 'Kill it' }).click()
  await waitForSimTime(page, 3)
  expect(await hashAt(page, 1)).toBe(early)
  expect(await hashAt(page, 3)).not.toBe(late)
})

test('a replay is saved on the device, shows the same run, and cannot be changed', async ({ page }) => {
  await page.goto('/new?template=shop')
  await page.getByTestId('play').click()
  await waitForSimTime(page, 1)
  await component(page, 'Orders').click()
  await page.getByRole('button', { name: 'Kill it' }).click()
  await waitForSimTime(page, 3)
  await page.getByTestId('play').click()
  await page.getByRole('button', { name: 'Save a replay' }).click()
  const hash = await hashAt(page, 3)
  const seen = await picture(page)

  await page.getByRole('button', { name: 'Replays', exact: true }).click()
  await page.getByRole('link', { name: /Online shop/ }).click()
  await expect(page.getByText('This is a replay')).toBeVisible()
  await expect.poll(() => picture(page)).toBe(seen)
  expect(await hashAt(page, 3)).toBe(hash)
  await expect(page.getByTestId('headline')).toContainText('Orders was killed')
  await component(page, 'Orders').click()
  await expect(page.getByLabel('Name')).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Kill it' })).toBeHidden()

  await page.getByRole('button', { name: 'Copy this design' }).click()
  await expect(page).toHaveURL(/\/design\//)
  await expect(page.locator('.module')).toHaveCount(5)
})

test('an unknown replay says so', async ({ page }) => {
  await page.goto('/replay/does-not-exist')
  await expect(page.getByRole('heading', { name: 'There is no replay here' })).toBeVisible()
})
