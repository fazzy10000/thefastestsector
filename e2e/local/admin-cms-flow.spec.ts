import fs from 'node:fs'
import path from 'node:path'
import {
  ADMIN_AUTH_ROUTES,
  ADMIN_PROTECTED_ROUTES,
  E2E_SEED_TARGETS,
} from '../route-manifest'
import { assertVisualSanity, expect, test } from '../fixtures/health'

const VALID_PNG_BUFFER = fs.readFileSync(path.resolve(process.cwd(), 'public', 'tfs-logo.png'))

async function loginAsSeededAdmin(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/admin/login')
  await page.getByPlaceholder('admin@example.com').fill(E2E_SEED_TARGETS.adminEmail)
  await page.getByPlaceholder('Your password').fill(E2E_SEED_TARGETS.adminPassword)
  await page.getByRole('button', { name: /^Sign In$/i }).click()
  await expect(page).toHaveURL(/\/admin$/)
  await expect(page.locator('h1')).toHaveText('Dashboard')

  // Mark the spotlight tour as seen so its overlay never intercepts automated CMS actions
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

test.describe('Admin auth flows, full TipTap CMS publish journey, R2 upload, and protected routes', () => {
  test('renders all ADMIN_AUTH_ROUTES and redirects unauthenticated /admin requests to /admin/login', async ({
    page,
  }) => {
    await page.goto('/admin')
    await expect(page).toHaveURL(/\/admin\/login$/)

    for (const entry of ADMIN_AUTH_ROUTES) {
      const res = await page.goto(entry.samplePath)
      expect(res?.status()).toBe(200)
      await expect(page.locator('h1').first()).toContainText(entry.expectedHeading)
      await assertVisualSanity(page, { mode: 'admin-auth' })
    }

    // Also verify valid seeded invite and reset token states render the forms cleanly
    await page.goto('/admin/signup?token=e2e-invite-1')
    await expect(page.getByText('e2e-invited@tfs.local')).toBeVisible()
    await assertVisualSanity(page, { mode: 'admin-auth' })

    await page.goto('/admin/reset?token=e2e-reset-1')
    await expect(page.getByText(E2E_SEED_TARGETS.adminEmail)).toBeVisible()
    await assertVisualSanity(page, { mode: 'admin-auth' })
  })

  test('creates & publishes a TipTap article, verifies public + sitemap live propagation, uploads R2 media, and cleans up', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await loginAsSeededAdmin(page)

    const uniqueSuffix = Date.now()
    const articleTitle = `Suzuka Telemetry Report ${uniqueSuffix}`
    const expectedSlug = `suzuka-telemetry-report-${uniqueSuffix}`
    let createdArticleId: string | null = null
    let uploadedMediaId: string | null = null

    try {
      // 1. Author & publish a new article in TipTap (ArticleEditor)
      await page.goto('/admin/new')
      await expect(page.locator('h1')).toHaveText('New Article')

      await page.getByPlaceholder('Article title').fill(articleTitle)
      await expect(page.locator('input').nth(1)).toHaveValue(expectedSlug)

      await page
        .getByPlaceholder('Write a short excerpt...')
        .fill('High-speed Esses aero load comparison from Friday practice at Suzuka.')

      const proseMirror = page.locator('.ProseMirror')
      await proseMirror.click()
      await page.keyboard.type(
        'Teams tested revised rear wing flap Gurney trims through Sector 1 at Suzuka.',
      )

      await page.getByPlaceholder('Or paste image URL').fill('/tfs-logo.png')
      await page
        .locator('[data-tour="editor-category"] select')
        .selectOption('formula-1')
      await page.getByPlaceholder('tag1, tag2, tag3').fill('suzuka, telemetry, f1')

      await page.getByRole('button', { name: /^Publish$/i }).click()
      await expect(page).toHaveURL(/\/admin\/edit\/([a-zA-Z0-9_-]+)$/)
      await expect(page.getByText(/Published\. You can keep editing\./i)).toBeVisible()

      const match = page.url().match(/\/admin\/edit\/([^/?#]+)/)
      createdArticleId = match?.[1] ?? null
      expect(createdArticleId).toBeTruthy()

      // 2. Verify live public rendering on /, /category/formula-1, /formula-1/<slug>, and /sitemap.xml
      await page.goto('/')
      await expect(page.getByText(articleTitle).first()).toBeVisible()
      await assertVisualSanity(page, { mode: 'public' })

      await page.goto('/category/formula-1')
      await expect(page.getByText(articleTitle).first()).toBeVisible()
      await assertVisualSanity(page, { mode: 'public' })

      const publicRes = await page.goto(`/formula-1/${expectedSlug}`)
      expect(publicRes?.status()).toBe(200)
      await expect(page.locator('h1')).toContainText(articleTitle)
      await expect(
        page.getByText(
          'Teams tested revised rear wing flap Gurney trims through Sector 1 at Suzuka.',
        ),
      ).toBeVisible()
      await assertVisualSanity(page, { mode: 'public' })

      const sitemapRes = await page.request.get('/sitemap.xml')
      expect(sitemapRes.status()).toBe(200)
      expect(await sitemapRes.text()).toContain(`/formula-1/${expectedSlug}`)

      // 3. Upload a real image to R2 via /admin/media and verify it renders from /media/images/...
      await page.goto('/admin/media')
      await expect(page.locator('h1')).toHaveText('Media library')

      const fileInput = page.locator('input[type="file"]').first()
      await fileInput.setInputFiles({
        name: `e2e-upload-${uniqueSuffix}.png`,
        mimeType: 'image/png',
        buffer: VALID_PNG_BUFFER,
      })

      await expect(page.getByText(`e2e-upload-${uniqueSuffix}`).first()).toBeVisible()

      const mediaListRes = await page.request.get('/api/media?limit=10')
      expect(mediaListRes.status()).toBe(200)
      const mediaList = (await mediaListRes.json()) as {
        assets: Array<{ id: string; name: string; url: string }>
      }
      const uploadedAsset = mediaList.assets.find((a) => a.name === `e2e-upload-${uniqueSuffix}`)
      expect(uploadedAsset).toBeTruthy()
      uploadedMediaId = uploadedAsset!.id

      await assertVisualSanity(page, { mode: 'admin' })

      const r2Fetch = await page.request.get(uploadedAsset!.url)
      expect(r2Fetch.status()).toBe(200)
      expect(r2Fetch.headers()['content-type']).toContain('image/png')
    } finally {
      // Restore seeded state so subsequent mobile/visual suites see deterministic counts
      if (createdArticleId) {
        const delRes = await page.request.delete(`/api/articles/${createdArticleId}`)
        expect(delRes.status()).toBe(200)
      }
      if (uploadedMediaId) {
        const delMediaRes = await page.request.delete(`/api/media/${uploadedMediaId}`)
        expect(delMediaRes.status()).toBe(200)
      }
    }
  })

  test('visits every ADMIN_PROTECTED_ROUTES entry with zero console/page errors or 5xx responses', async ({
    page,
  }) => {
    test.setTimeout(150_000)
    await loginAsSeededAdmin(page)

    for (const entry of ADMIN_PROTECTED_ROUTES) {
      const res = await page.goto(entry.samplePath, { waitUntil: 'domcontentloaded' })
      expect(res?.status(), `Unexpected status on ${entry.samplePath}`).toBe(200)
      await expect(page).not.toHaveURL(/\/admin\/login$/)

      const h1 = page.locator('h1').first()
      await expect(h1, `Unexpected heading on ${entry.samplePath}`).toContainText(
        entry.expectedHeading,
      )

      await assertVisualSanity(page, { mode: 'admin' })
    }
  })
})
