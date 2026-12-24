import { component, expect, test } from './helpers'

test('a challenge can be solved, and the server decides about it', async ({ page }) => {
  await page.goto('/challenges')
  await page.getByRole('link', { name: /The database dies/ }).click()
  await page.getByRole('button', { name: 'Start', exact: true }).click()

  await page.getByRole('button', { name: 'Submit' }).click()
  await expect(page.getByTestId('points')).toHaveText(/^[1-5]?\d of 100 points$/)
  await expect(page.getByText('It does not hold yet.')).toBeVisible()
  await page.getByRole('button', { name: 'Keep trying' }).click()

  await component(page, 'Orders').click()
  await page.getByLabel('Read replicas').fill('1')
  await page.getByLabel('Read replicas').press('Enter')
  await page.getByRole('button', { name: 'Submit' }).click()
  await expect(page.getByText('It holds.')).toBeVisible()
  await expect(page.getByTestId('points')).toHaveText(/^(7|8|9)\d of 100 points$/)

  await page.getByRole('link', { name: 'All challenges' }).click()
  await expect(page.getByRole('link', { name: /The database dies/ })).toContainText('Solved')
})

test('practice runs contain the faults of the challenge', async ({ page }) => {
  await page.goto('/challenges/one-database')
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await page.getByTestId('play').click()
  await expect(component(page, 'Orders')).toContainText('Down', { timeout: 20_000 })
})

test('changing the traffic does not count, and a lost connection is explained', async ({ page, context }) => {
  await page.goto('/challenges/one-database')
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await component(page, 'Shoppers').click()
  await page.getByLabel('Requests', { exact: true }).fill('1')
  await page.getByLabel('Requests', { exact: true }).press('Enter')
  await page.getByRole('button', { name: 'Submit' }).click()
  await expect(page.getByText('The traffic cannot be changed in a challenge.')).toBeVisible()
  await page.getByRole('button', { name: 'Close' }).click()
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Submit' }).click()
  await expect(page.getByText(/scored on the server, and it cannot be reached/)).toBeVisible()
})

test('unknown challenges are not found, and scores need a design', async ({ page, request }) => {
  expect((await page.goto('/challenges/nothing'))?.status()).toBe(404)
  const answer = await request.post('/api/challenges/one-database', { headers: { 'sec-fetch-site': 'same-origin' }, data: { points: 100, passed: true } })
  expect(answer.status()).toBe(400)
})
