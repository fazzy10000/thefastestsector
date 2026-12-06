import { E2E_SEED_TARGETS } from '../route-manifest'
import { expect, test } from '../fixtures/health'
import { toDatetimeLocalValue } from '../../src/lib/datetimeLocal'

async function loginAsSeededAdmin(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/admin/login')
  await page.getByPlaceholder('admin@example.com').fill(E2E_SEED_TARGETS.adminEmail)
  await page.getByPlaceholder('Your password').fill(E2E_SEED_TARGETS.adminPassword)
  await page.getByRole('button', { name: /^Sign In$/i }).click()
  await expect(page).toHaveURL(/\/admin$/)
  await page.evaluate(async () => {
    const res = await fetch('/api/auth/me')
    const data = (await res.json()) as { user?: { uid?: string } | null }
    if (data.user?.uid) {
      localStorage.setItem(`tfs_admin_tour_seen_${data.user.uid}`, String(Date.now()))
    }
  })
  const skipBtn = page.getByRole('button', { name: /Skip tour/i })
  if (await skipBtn.isVisible().catch(() => false)) {
    await skipBtn.click()
  }
}

test('schedules an article in the editor and publishes it only after that time', async ({
  page,
  request,
}) => {
  test.setTimeout(90_000)
  await loginAsSeededAdmin(page)

  const uniqueSuffix = Date.now()
  const articleTitle = `Embargo Release ${uniqueSuffix}`
  const expectedSlug = `embargo-release-${uniqueSuffix}`
  let createdArticleId: string | null = null

  try {
    await page.goto('/admin/new')
    await expect(page.locator('h1')).toHaveText('New Article')
    await page.getByPlaceholder('Article title').fill(articleTitle)
    await expect(page.locator('input').nth(1)).toHaveValue(expectedSlug)
    await page.getByPlaceholder('Write a short excerpt...').fill('Held until the scheduled second.')
    await page.locator('.ProseMirror').click()
    await page.keyboard.type('This copy must stay offline until the scheduled time.')
    await page.getByPlaceholder('Or paste image URL').fill('/tfs-logo.png')

    const publishAt = Date.now() + 20_000
    await page.locator('input[type="datetime-local"]').fill(toDatetimeLocalValue(publishAt))
    await page.getByRole('button', { name: /^Schedule$/i }).click()
    await expect(page).toHaveURL(/\/admin\/edit\/([a-zA-Z0-9_-]+)$/)
    await expect(page.getByText(/Scheduled\. You can keep editing\./i)).toBeVisible()

    const match = page.url().match(/\/admin\/edit\/([^/?#]+)/)
    createdArticleId = match?.[1] ?? null
    expect(createdArticleId).toBeTruthy()

    const staffRes = await page.request.get(`/api/articles/by-slug/${expectedSlug}`)
    expect(staffRes.status()).toBe(200)
    const staffBody = (await staffRes.json()) as {
      article: { status: string; scheduledAt: number | null }
    }
    expect(staffBody.article.status).toBe('scheduled')
    expect(staffBody.article.scheduledAt).toBeGreaterThan(Date.now())

    const early = await request.get(`/formula-1/${expectedSlug}`)
    expect(early.status()).toBe(404)
    const stillScheduled = await page.request.get(`/api/articles/by-slug/${expectedSlug}`)
    const stillBody = (await stillScheduled.json()) as { article: { status: string } }
    expect(stillBody.article.status).toBe('scheduled')

    const remaining = (staffBody.article.scheduledAt ?? publishAt) - Date.now()
    expect(remaining).toBeGreaterThan(0)
    await page.waitForTimeout(remaining + 1_000)

    const live = await request.get(`/formula-1/${expectedSlug}`)
    expect(live.status()).toBe(200)
    const html = await live.text()
    expect(html).toContain(articleTitle)

    await page.goto(`/formula-1/${expectedSlug}`)
    await expect(page.locator('h1')).toContainText(articleTitle)
    await expect(
      page.getByText('This copy must stay offline until the scheduled time.'),
    ).toBeVisible()
  } finally {
    if (createdArticleId) {
      const delRes = await page.request.delete(`/api/articles/${createdArticleId}`)
      expect(delRes.status()).toBe(200)
    }
  }
})
