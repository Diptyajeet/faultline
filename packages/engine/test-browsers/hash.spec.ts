import { expect, test } from '@playwright/test'
import { GOLDEN_HASH } from '../test/golden'
import { askWorker } from './ask-worker'

test('this browser computes the same run as Node', async ({ page }) => {
  expect(await askWorker(page, 'hash')).toBe(GOLDEN_HASH)
})
