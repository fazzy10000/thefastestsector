import { expect, test } from '../fixtures/health'

test('series calendars show race cards for every championship', async ({ page }) => {
  await page.goto('/formula-1/calendar')
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Formula 1 calendar/i)
  await expect(page.getByText('Next race')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Completed' })).toBeVisible()
  await expect(page.getByRole('link', { name: /Australian Grand Prix/i })).toBeVisible()
  await expect(page.getByRole('link', { name: /Monaco Grand Prix/i })).toBeVisible()

  await page.goto('/feeder-series/calendar')
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Feeder Series calendar/i)
  await expect(page.getByRole('heading', { level: 2, name: 'Formula 2', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Formula 3', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: /Formula 2 Melbourne Round/i })).toBeVisible()
  await expect(page.getByRole('link', { name: /Formula 3 Melbourne Round/i })).toBeVisible()

  await page.goto('/indycar/calendar')
  await expect(page.getByRole('link', { name: /Indianapolis 500/i })).toBeVisible()
  await expect(page.getByText('Next race')).toBeVisible()
})
