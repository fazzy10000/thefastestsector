import { E2E_SEED_TARGETS } from '../route-manifest'
import { expect, test } from '../fixtures/health'

test('fans can vote in a poll and submit a prediction', async ({ page }) => {
  await page.goto(`/interactive/polls/${E2E_SEED_TARGETS.pollSlug}`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/wheel-to-wheel/i)
  await page.getByRole('button', { name: 'Formula 1' }).click()
  await page.getByRole('button', { name: 'Submit answers' }).click()
  await expect(page.getByRole('button', { name: /Formula 1/ })).toContainText('%')

  await page.goto(`/interactive/predictions/${E2E_SEED_TARGETS.predictionSlug}`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Who wins the Monaco GP/i)
  await page.getByRole('button', { name: 'Other' }).click()
  await page.getByPlaceholder('Type a prediction or answer').fill('Oscar Piastri')
  await page.getByRole('button', { name: 'Submit prediction' }).click()
  await expect(page.getByText('Your answer: Oscar Piastri')).toBeVisible()
})
