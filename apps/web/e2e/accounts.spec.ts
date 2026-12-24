import type { Page } from '@playwright/test'
import { anotherVisitor, expect, share, test } from './helpers'

const PASSWORD = 'long enough for a test'
const newEmail = (): string => `${Math.random().toString(36).slice(2)}@example.test`

async function signUp(page: Page, email = newEmail()): Promise<string> {
  await page.goto('/sign-in')
  await page.getByRole('button', { name: 'Create an account' }).click()
  await page.getByLabel('Name').fill('Ada Test')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByText('Signed in as Ada Test')).toBeVisible()
  return email
}
const card = (page: Page, title: string) => page.getByRole('listitem').filter({ hasText: title })

test('work made as a guest moves into a new account and is there on another device', async ({ page, browser }) => {
  await page.goto('/new?template=shop')
  await expect(page.locator('.module')).toHaveCount(5)
  // One design stays on the device, the other was shared before signing up.
  await page.goto('/new?template=cached')
  await share(page, 'watch')
  await page.goto('/designs')
  await expect(card(page, 'Online shop')).toBeVisible()
  const email = await signUp(page)
  await expect(page.getByText('are now in your account')).toBeVisible()

  const elsewhere = await anotherVisitor(browser)
  await elsewhere.goto('/sign-in')
  await elsewhere.getByLabel('Email').fill(email)
  await elsewhere.getByLabel('Password').fill(PASSWORD)
  await elsewhere.getByRole('button', { name: 'Sign in' }).click()
  await expect(card(elsewhere, 'Cached reads')).toBeVisible()
  await elsewhere.getByRole('link', { name: /Online shop/ }).click()
  await expect(elsewhere.locator('.module')).toHaveCount(5)
  await expect(elsewhere.getByTestId('saved')).toHaveText('Saved')
  // Changes reach the first device too.
  await page.getByRole('link', { name: /Online shop/ }).click()
  await expect(page.locator('.module')).toHaveCount(5)
  await elsewhere.keyboard.press('5')
  await expect(page.locator('.module')).toHaveCount(6)
})

test('designs can be found, renamed, duplicated and deleted', async ({ page }) => {
  await signUp(page)
  await expect(page.getByRole('heading', { name: 'No designs yet' })).toBeVisible()
  await page.goto('/new?template=shop')
  await expect(page.getByTestId('saved')).toHaveText('Saved')
  await page.goto('/designs')
  await page.getByRole('button', { name: 'Actions for Online shop' }).click()
  await page.getByRole('menuitem', { name: 'Rename' }).click()
  await page.getByLabel('Title').fill('Bookshop')
  await page.getByRole('button', { name: 'Rename' }).click()
  await expect(card(page, 'Bookshop')).toBeVisible()
  await page.getByRole('button', { name: 'Actions for Bookshop' }).click()
  await page.getByRole('menuitem', { name: 'Duplicate' }).click()
  await expect(card(page, 'Bookshop (copy)')).toBeVisible()
  await page.getByRole('searchbox').fill('copy')
  await expect(page.getByRole('listitem')).toHaveCount(1)
  await page.getByRole('button', { name: 'Actions for Bookshop (copy)' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByText('No design matches')).toBeVisible()
  await page.getByRole('searchbox').fill('')
  await expect(page.getByRole('listitem')).toHaveCount(1)
  // The new title also shows in the editor.
  await page.getByRole('link', { name: /Bookshop/ }).click()
  await expect(page.getByLabel('Title')).toHaveValue('Bookshop')
})

test('a wrong password is explained, and signing out works', async ({ page }) => {
  const email = await signUp(page)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()
  await page.goto('/sign-in')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('something else')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('Invalid email or password')).toBeVisible()
})
