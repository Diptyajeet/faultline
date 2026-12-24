import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { component, expect, test, waitForSimTime } from './helpers'

const RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** Every main screen, in the state in which it shows the most. */
const SCREENS: Record<string, (page: Page) => Promise<void>> = {
  landing: async (page) => {
    await page.goto('/')
    await expect(component(page, 'Shop A')).toBeVisible()
  },
  challenges: async (page) => {
    await page.goto('/challenges')
  },
  briefing: async (page) => {
    await page.goto('/challenges/ten-times')
    await expect(page.getByRole('dialog')).toBeVisible()
  },
  score: async (page) => {
    await page.goto('/challenges/one-database')
    await page.getByRole('button', { name: 'Start', exact: true }).click()
    await page.getByRole('button', { name: 'Submit' }).click()
    await expect(page.getByTestId('points')).toBeVisible()
  },
  'broken design': async (page) => {
    await page.goto('/new?template=shop')
    await page.getByTestId('play').click()
    await waitForSimTime(page, 1)
    await component(page, 'Orders').click()
    await page.getByRole('button', { name: 'Kill it' }).click()
    await expect(component(page, 'Shop A')).toContainText('Failing')
    await page.getByRole('button', { name: 'Charts' }).click()
  },
  share: async (page) => {
    await page.goto('/new?template=shop')
    await page.getByRole('button', { name: 'Share', exact: true }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
  },
  designs: async (page) => {
    await page.goto('/new?template=shop')
    await expect(component(page, 'Orders')).toBeVisible()
    await page.goto('/designs')
    await expect(page.getByRole('link', { name: /Online shop/ })).toBeVisible()
  },
  'sign in': async (page) => {
    await page.goto('/sign-in')
  },
}

for (const theme of ['dark', 'light']) {
  for (const [name, open] of Object.entries(SCREENS)) {
    test(`${name} in ${theme} has no accessibility problems`, async ({ page, context, baseURL }) => {
      await context.addCookies([{ name: 'theme', value: theme, url: baseURL }])
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await open(page)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      // Text that is still fading in would be measured with the wrong contrast.
      await page.evaluate(() => Promise.all(document.getAnimations().filter((each) => each.effect?.getTiming().iterations !== Infinity).map((each) => each.finished.catch(() => null))))
      const { violations } = await new AxeBuilder({ page }).withTags(RULES).analyze()
      expect(violations.map(({ id, impact, nodes }) => `${impact} ${id}: ${nodes.map((node) => node.target).join(', ')}`)).toEqual([])
    })
  }
}
