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

test('without an API key there are no AI explanations', async ({ page }) => {
  const asked = page.waitForResponse('**/api/review')
  await page.goto('/new?template=shop')
  expect(await (await asked).json()).toEqual({ enabled: false })
  await expect(page.getByRole('region', { name: 'Weak points' })).toContainText('Orders has only one server')
  await expect(page.getByRole('button', { name: 'Explain with AI' })).toHaveCount(0)
  const answer = await page.evaluate(() => fetch('/api/review', { method: 'POST', body: '{}' }).then((response) => response.status))
  expect(answer).toBe(404)
})

test('an AI suggestion changes nothing until it is applied', async ({ page }) => {
  // The model is replaced here. test/ai-review.test.ts covers the server side.
  await page.route('**/api/review', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { enabled: true } })
    const { nodes } = route.request().postDataJSON() as { nodes: { id: string; name: string }[] }
    const target = nodes.find((node) => node.name === 'Orders')!.id
    return route.fulfill({ json: { explanation: 'Orders is <b>alone</b>.', suggestions: [{ reason: 'Two can take over.', changes: [{ target, setting: 'replicas', value: 2 }] }] } })
  })
  await page.goto('/new?template=shop')
  const review = page.getByRole('region', { name: 'Weak points' })
  await review.getByRole('button', { name: 'Explain with AI' }).click()
  await expect(review.getByText('Orders is <b>alone</b>.')).toBeVisible()
  await expect(review).toContainText(/Orders: .+ → 2/)
  await expect(review).toContainText('Orders has only one server')
  await review.getByRole('button', { name: 'Apply this change' }).click()
  await expect(review).not.toContainText('Orders has only one server')
})
