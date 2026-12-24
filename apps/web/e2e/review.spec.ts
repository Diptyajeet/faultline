import { component, expect, test } from './helpers'

test('a weak point is proved, fixed, and then survives the same fault', async ({ page }) => {
  await page.goto('/new?template=shop')
  const review = page.getByRole('region', { name: 'Weak points' })
  await expect(review).toContainText('Orders has only one server')

  await page.getByRole('button', { name: 'Prove it: Orders has only one server' }).click()
  await expect(component(page, 'Orders')).toContainText('Down')
  await expect(page.getByTestId('headline')).toContainText('A server of Orders was killed. The failure spread to')

  await review.getByRole('button', { name: 'Add a replica that can take over' }).click()
  await expect(review).not.toContainText('Orders has only one server')
  await expect(component(page, 'Orders')).toContainText('2 up')
  await expect(page.getByRole('list').getByText('A replica of Orders became the primary.').first()).toBeVisible()

  // One undo takes the whole fix back.
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(review).toContainText('Orders has only one server')
})

test('challenges do not give their answer away', async ({ page }) => {
  await page.goto('/challenges/one-database')
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(component(page, 'Orders')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Weak points' })).toHaveCount(0)
})
