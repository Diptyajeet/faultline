import { component, expect, simTime, test, waitForSimTime } from './helpers'

test('a visitor sees the system fail, adds a replica and sees it survive', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('this database dies')
  await expect(component(page, 'Orders')).toHaveAttribute('data-status', 'down')
  await expect(page.getByTestId('narrator')).toContainText('The failure spread to')
  await page.getByRole('button', { name: 'Add a replica' }).click()
  await expect(page.getByTestId('narrator')).toContainText('replica is taking over')
  await expect(component(page, 'Orders')).toHaveAttribute('data-status', 'healthy')
  await page.getByRole('link', { name: 'Break it yourself' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Online shop' })).toBeAttached()
})

test('a new design is still there after leaving at once, even when storage is slow', async ({ page }) => {
  // Keeps every write unfinished for a while. The browser drops it if the page closes before that.
  await page.addInitScript(() => {
    const add = IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add = function (...values) {
      const request = add.apply(this, values)
      const until = performance.now() + 700
      const hold = (): void => {
        if (performance.now() < until) this.count().onsuccess = hold
      }
      hold()
      return request
    }
  })
  await page.goto('/new?template=shop')
  await expect(page.locator('.module')).toHaveCount(5)
  await page.goto('/designs')
  await page.getByRole('link', { name: /Online shop/ }).click()
  await expect(page.locator('.module')).toHaveCount(5)
})

test('a guest builds a system by keyboard, runs it, and finds it again after a reload', async ({ page }) => {
  await page.goto('/new')
  await expect(page.getByText('An empty canvas')).toBeVisible()
  await page.keyboard.press('1')
  await page.keyboard.press('3')
  await page.keyboard.press('4')
  await expect(page.locator('.module')).toHaveCount(3)

  const connect = async (from: string, to: string) => {
    await page.keyboard.press('Control+k')
    await page.getByRole('combobox', { name: 'Search commands' }).fill(`select ${from}`)
    await page.keyboard.press('Enter')
    await page.getByLabel(`Connect ${from} to`).selectOption({ label: to })
  }
  await connect('Traffic', 'Service')
  await connect('Service', 'Database')
  await expect(page.locator('.react-flow__edge')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await page.getByTestId('play').click()
  await waitForSimTime(page, 1)
  await expect(page.getByTestId('readouts')).toContainText('Answered')

  await page.reload()
  await expect(page.locator('.module')).toHaveCount(3)
  await expect(page.locator('.react-flow__edge')).toHaveCount(2)
})

test('killing and repairing a component by hand', async ({ page }) => {
  await page.goto('/new?template=shop')
  await page.getByTestId('play').click()
  await waitForSimTime(page, 1)
  await component(page, 'Orders').click()
  await page.getByRole('button', { name: 'Kill it' }).click()
  await expect(component(page, 'Shoppers')).toHaveAttribute('data-status', 'failing')
  await page.getByRole('button', { name: 'Repair' }).click()
  await expect(component(page, 'Orders')).toHaveAttribute('data-status', 'healthy')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('headline')).toContainText('Orders was killed. The failure spread to')
})

test('undo, redo, copy, paste and delete', async ({ page }) => {
  await page.goto('/new?template=shop')
  await expect(page.locator('.module')).toHaveCount(5)
  await component(page, 'Orders').click()
  await page.keyboard.press('Control+c')
  await page.keyboard.press('Control+v')
  await expect(page.locator('.module')).toHaveCount(6)
  await page.keyboard.press('Control+z')
  await expect(page.locator('.module')).toHaveCount(5)
  await page.keyboard.press('Control+Shift+z')
  await expect(page.locator('.module')).toHaveCount(6)
  await component(page, 'Shop A').click()
  await page.keyboard.press('Delete')
  await expect(page.locator('.module')).toHaveCount(5)
  await expect(page.locator('.react-flow__edge')).toHaveCount(3)
})

test('dragging a component from the palette and changing a setting during a run', async ({ page }) => {
  await page.goto('/new?template=shop')
  await page.getByRole('button', { name: 'Add Queue' }).dragTo(page.locator('.react-flow__pane'), { targetPosition: { x: 200, y: 80 } })
  await expect(component(page, 'Queue')).toBeVisible()
  await page.getByTestId('play').click()
  await waitForSimTime(page, 0.5)
  await expect(page.getByText('Design changed')).toBeHidden()
  await component(page, 'Shop A').click()
  await page.getByLabel('Instances').fill('9999')
  await page.getByLabel('Instances').press('Enter')
  await expect(page.getByLabel('Instances')).toHaveValue('50')
  await expect(page.getByText('Design changed. Restart to apply.')).toBeVisible()
  await page.getByRole('button', { name: 'Restart', exact: true }).last().click()
  await expect(page.getByText('Design changed')).toBeHidden()
})

test('a design with an error says what is wrong instead of running', async ({ page }) => {
  await page.goto('/new')
  await page.keyboard.press('3')
  await page.getByTestId('play').click()
  await expect(page.getByRole('status').getByText('Add a traffic component.')).toBeVisible()
  expect(await simTime(page)).toBe(0)
})

test('on a phone the design can be watched and broken but not edited', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/new?template=cached')
  await expect(page.getByText('please use a tablet or a computer')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Components' })).toBeHidden()
  await page.getByTestId('play').click()
  await waitForSimTime(page, 0.5)
  await component(page, 'Library').click()
  await page.getByRole('button', { name: 'Kill it' }).click()
  await expect(component(page, 'Library')).toHaveAttribute('data-status', 'down')
  const width = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(width).toBeLessThanOrEqual(390)
})

for (const width of [390, 320]) {
  test(`at ${width} pixels every page fits`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    for (const path of ['/', '/challenges', '/designs', '/sign-in', '/new?template=shop']) {
      await page.goto(path)
      const theme = page.getByRole('button', { name: 'Switch between light and dark' })
      await expect(theme, path).toBeInViewport({ ratio: 1 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(width)
    }
  })
}

test('a design that is open keeps running, breaking and being fixed without a connection', async ({ page, context }) => {
  await page.goto('/new?template=shop')
  await expect(component(page, 'Orders')).toBeVisible()
  // The worker listens as soon as all of its code has arrived.
  await expect.poll(async () => Promise.all(page.workers().map((worker) => worker.evaluate(() => Boolean(self.onmessage))))).toEqual([true])
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Prove it: Orders has only one server' }).click()
  await expect(component(page, 'Orders')).toHaveAttribute('data-status', 'down')
  await page.getByRole('button', { name: 'Add a replica that can take over' }).click()
  await expect(page.getByText('None of the usual ones')).toBeVisible()
})
