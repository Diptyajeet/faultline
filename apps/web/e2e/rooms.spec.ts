import { anotherVisitor, component, expect, hashAt, share, simTime, test, waitForSimTime } from './helpers'

test('two people edit one design, see each other, and share a run', async ({ page, browser }) => {
  await page.goto('/new?template=shop')
  const link = await share(page, 'edit')
  const other = await anotherVisitor(browser)
  await other.goto(link)
  await expect(other.locator('.module')).toHaveCount(5)

  // Presence
  await expect(page.getByRole('button', { name: /^Follow Guest/ })).toHaveCount(1)
  await other.mouse.move(600, 300)
  await expect(page.getByTestId('cursor')).toBeVisible()
  await component(other, 'Orders').click()
  await expect(component(page, 'Orders')).toContainText('Guest')

  // Both change different settings of one component
  await component(page, 'Orders').click()
  await page.getByLabel('Connections').fill('41')
  await page.keyboard.press('Enter')
  await other.getByLabel('Read replicas').fill('2')
  await other.keyboard.press('Enter')
  await expect(page.getByLabel('Read replicas')).toHaveValue('2')
  await expect(other.getByLabel('Connections')).toHaveValue('41')

  // One presses Play, the other breaks something, and both see the same
  await page.getByTestId('play').click()
  await waitForSimTime(other, 1)
  await component(other, 'Front door').click()
  await other.getByRole('button', { name: 'Kill it' }).click()
  await expect(component(page, 'Front door')).toHaveAttribute('data-status', 'down')
  await waitForSimTime(page, 3)
  await other.getByTestId('play').click()
  await expect(page.getByTestId('play')).toContainText('Play')
  await other.getByRole('slider', { name: 'Moment in the run' }).focus()
  await other.keyboard.press('ArrowLeft')
  const moment = await simTime(other)
  await expect.poll(() => simTime(page)).toBe(moment)
  expect(await hashAt(page, 2)).toBe(await hashAt(other, 2))

  // Undo takes back my own change and not the other person's
  await page.locator('.react-flow__pane').click({ position: { x: 20, y: 20 } })
  await page.keyboard.press('Control+z')
  await component(page, 'Orders').click()
  await expect(page.getByLabel('Connections')).toHaveValue('30')
  await expect(page.getByLabel('Read replicas')).toHaveValue('2')

  await other.close()
  await expect(page.getByRole('button', { name: /^Follow Guest/ })).toHaveCount(0)
})

test('changes made offline are merged', async ({ page, browser }) => {
  await page.goto('/new?template=shop')
  const link = await share(page, 'edit')
  const other = await anotherVisitor(browser)
  await other.goto(link)
  await expect(other.locator('.module')).toHaveCount(5)

  await other.context().setOffline(true)
  await expect(other.getByText('You are offline')).toBeVisible()
  await component(other, 'Shop A').click()
  await other.keyboard.press('Delete')
  await other.keyboard.press('6')
  await expect(other.locator('.module')).toHaveCount(5)
  // Meanwhile somebody changes the component that was deleted, and adds another one.
  await component(page, 'Shop A').click()
  await page.getByLabel('Instances').fill('9')
  await page.keyboard.press('Enter')
  await page.keyboard.press('5')
  await expect(page.locator('.module')).toHaveCount(6)

  await other.context().setOffline(false)
  for (const each of [page, other]) {
    await expect(each.getByText('You are offline')).toBeHidden()
    await expect(component(each, 'Shop A')).toHaveCount(0)
    await expect(component(each, 'Queue')).toHaveCount(1)
    await expect(component(each, 'Cache')).toHaveCount(1)
    await expect(each.locator('.module')).toHaveCount(6)
  }
  const design = (each: typeof page) => each.evaluate(() => JSON.stringify((window as unknown as { faultline: { design(): unknown } }).faultline.design()))
  expect(await design(page)).toBe(await design(other))
})

test('a viewer watches but cannot change anything, until the owner allows it', async ({ page, browser }) => {
  await page.goto('/new?template=shop')
  const link = await share(page, 'watch')
  const viewer = await anotherVisitor(browser)
  await viewer.goto(link)
  await expect(viewer.getByText('You can watch this design.')).toBeVisible()
  await expect(viewer.getByTestId('play')).toBeDisabled()
  await expect(viewer.getByRole('navigation', { name: 'Components' })).toBeHidden()
  await component(viewer, 'Orders').click()
  await expect(viewer.getByRole('button', { name: 'Kill it' })).toBeHidden()
  await viewer.keyboard.press('Delete')
  await viewer.keyboard.press('4')
  await page.getByTestId('play').click()
  await waitForSimTime(viewer, 1)
  await expect(viewer.locator('.module')).toHaveCount(5)

  await share(page, 'edit')
  await expect(viewer.getByTestId('play')).toBeEnabled()
  await expect(viewer.getByRole('button', { name: 'Kill it' })).toBeVisible()

  await share(page, 'Only me')
  await expect(viewer.getByRole('heading', { name: 'There is no design here' })).toBeVisible()
  const stranger = await anotherVisitor(browser)
  await stranger.goto(link)
  await expect(stranger.getByRole('heading', { name: 'There is no design here' })).toBeVisible()
})

test('following somebody shows what they look at', async ({ page, browser }) => {
  await page.goto('/new?template=shop')
  const other = await anotherVisitor(browser)
  await other.goto(await share(page, 'edit'))
  await expect(other.locator('.module')).toHaveCount(5)
  await other.getByRole('button', { name: /^Follow/ }).click()
  const scale = (each: typeof page) => each.locator('.react-flow__viewport').evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).a)
  await page.mouse.move(600, 300)
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 200)
  await expect.poll(async () => Math.abs(await scale(page) - await scale(other))).toBeLessThan(0.02)
  await other.mouse.move(600, 300)
  await other.mouse.wheel(0, -200)
  await expect(other.getByRole('button', { name: /^Follow/ })).toHaveAttribute('aria-pressed', 'false')
})

test('a shared replay can be watched by anyone', async ({ page, browser }) => {
  await page.goto('/new?template=shop')
  await page.getByTestId('play').click()
  await waitForSimTime(page, 1)
  await component(page, 'Orders').click()
  await page.getByRole('button', { name: 'Kill it' }).click()
  await waitForSimTime(page, 2.5)
  await page.getByTestId('play').click()
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  await page.getByRole('button', { name: 'Make a replay link' }).click()
  const link = await page.getByLabel('Link to the replay').inputValue()
  const other = await anotherVisitor(browser)
  await other.goto(link)
  await expect(other.getByText('This is a replay')).toBeVisible()
  await expect(other.getByTestId('headline')).toContainText('Orders was killed')
  expect(await hashAt(other, 2)).toBe(await hashAt(page, 2))
})

test('a late answer from the server does not undo the choice who may open a design', async ({ page }) => {
  await page.goto('/new?template=shop')
  let release = (): void => {}
  const chosen = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/api/designs/*/access', async (route) => {
    // The question is answered before the choice is saved, and the answer arrives after it.
    const response = await route.fetch()
    const body = await response.json() as object
    await chosen
    await route.fulfill({ response, json: { ...body, linkRole: 'none' } })
  }, { times: 1 })
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  const option = page.getByRole('radio', { name: 'edit' })
  await option.click()
  await expect(option).toBeChecked()
  const late = page.waitForResponse('**/api/designs/*/access')
  release()
  await late
  await expect(page.getByTestId('saved')).toHaveText('Saved')
  await expect(option).toBeChecked()
})

test('a visitor who is in the room before the owner continues the same document', async ({ page, browser }) => {
  // The owner can reach the web server, but not the room.
  let blocked = true
  await page.routeWebSocket(/\/rooms\//, (socket) => void (blocked ? socket.close() : socket.connectToServer()))
  await page.goto('/new?template=shop')
  const link = await share(page, 'edit')
  const other = await anotherVisitor(browser)
  await other.goto(link)
  await component(other, 'Shop A').click()
  await other.keyboard.press('Delete')
  await expect(other.locator('.module')).toHaveCount(4)
  await component(page, 'Shop B').click()
  await page.keyboard.press('Delete')
  await expect(page.locator('.module')).toHaveCount(4)

  blocked = false
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  for (const each of [page, other]) {
    await expect(each.locator('.module')).toHaveCount(3)
    await expect(component(each, 'Shop')).toHaveCount(1)
  }
})
