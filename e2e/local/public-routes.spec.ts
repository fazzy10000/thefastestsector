import {
  ArticleDetailResponseSchema,
  ArticlesListResponseSchema,
  AuthMeResponseSchema,
  QuizzesResponseSchema,
  ScheduleResponseSchema,
  SiteSettingsResponseSchema,
  StandingsResponseSchema,
  parseContract,
} from '../../src/lib/contracts'
import { E2E_SEED_TARGETS, PUBLIC_ROUTES, WILDCARD_ROUTES } from '../route-manifest'
import { assertVisualSanity, expect, test } from '../fixtures/health'

test.describe('Public routes, shared API contracts, and interactive reader journeys', () => {
  test('validates core public /api/* endpoints against shared Zod contracts', async ({
    request,
  }) => {
    const articlesRes = await request.get('/api/articles?status=published')
    expect(articlesRes.status()).toBe(200)
    const articlesPayload = parseContract(
      ArticlesListResponseSchema,
      await articlesRes.json(),
      'GET /api/articles',
    )
    expect(articlesPayload.articles.length).toBeGreaterThanOrEqual(6)

    const articleDetailRes = await request.get(
      `/api/articles/by-slug/${E2E_SEED_TARGETS.articleSlug}`,
    )
    expect(articleDetailRes.status()).toBe(200)
    const articleDetail = parseContract(
      ArticleDetailResponseSchema,
      await articleDetailRes.json(),
      'GET /api/articles/by-slug/:slug',
    )
    expect(articleDetail.article.id).toBe(E2E_SEED_TARGETS.articleId)

    const scheduleRes = await request.get('/api/schedule')
    expect(scheduleRes.status()).toBe(200)
    const schedulePayload = parseContract(
      ScheduleResponseSchema,
      await scheduleRes.json(),
      'GET /api/schedule',
    )
    expect(schedulePayload.events.length).toBeGreaterThanOrEqual(6)

    for (const series of ['f1', 'f2', 'f3', 'f1-academy', 'formula-e', 'indycar']) {
      const standingsRes = await request.get(`/api/standings?series=${series}`)
      expect(standingsRes.status(), `Standings status for ${series}`).toBe(200)
      const standingsPayload = parseContract(
        StandingsResponseSchema,
        await standingsRes.json(),
        `GET /api/standings?series=${series}`,
      )
      expect(standingsPayload.drivers.length).toBeGreaterThanOrEqual(1)
    }

    const quizzesRes = await request.get('/api/quizzes?status=published')
    expect(quizzesRes.status()).toBe(200)
    const quizzesPayload = parseContract(
      QuizzesResponseSchema,
      await quizzesRes.json(),
      'GET /api/quizzes',
    )
    expect(quizzesPayload.quizzes.some((q) => q.slug === E2E_SEED_TARGETS.quizSlug)).toBe(true)

    const settingsRes = await request.get('/api/settings')
    expect(settingsRes.status()).toBe(200)
    const settingsPayload = parseContract(
      SiteSettingsResponseSchema,
      await settingsRes.json(),
      'GET /api/settings',
    )
    expect(settingsPayload.settings.siteName).toBe('The Fastest Sector')

    const authMeRes = await request.get('/api/auth/me')
    expect(authMeRes.status()).toBe(200)
    const authMePayload = parseContract(
      AuthMeResponseSchema,
      await authMeRes.json(),
      'GET /api/auth/me',
    )
    expect(authMePayload.user).toBeNull()
  })

  test('renders every PUBLIC_ROUTES and WILDCARD_ROUTES manifest entry with valid landmarks & visual sanity', async ({
    page,
  }) => {
    test.setTimeout(180_000)

    for (const entry of [...PUBLIC_ROUTES, ...WILDCARD_ROUTES]) {
      const response = await page.goto(entry.samplePath, { waitUntil: 'domcontentloaded' })
      expect(response, `No response for ${entry.samplePath}`).not.toBeNull()

      if (entry.redirectsTo) {
        await expect(page).toHaveURL(new RegExp(`${entry.redirectsTo}$`))
      }

      if (entry.category === 'wildcard') {
        expect(response!.status()).toBe(404)
      } else {
        expect(response!.status(), `Unexpected status on ${entry.samplePath}`).toBe(200)
      }

      const h1 = page.locator('h1').first()
      await expect(h1, `Missing expected heading on ${entry.samplePath}`).toContainText(
        entry.expectedHeading,
      )

      await assertVisualSanity(page, { mode: 'public' })
    }

    // Exercise additional parameterized category, interactive, series, and article variants
    const extraVariants = [
      '/category/news',
      '/category/feeder-series',
      '/category/formula-e',
      '/category/indycar',
      '/category/f1-academy',
      '/category/exclusive',
      '/feeder-series/e2e-seeded-feeder-story',
      '/formula-e/e2e-seeded-fe-story',
      '/indycar/e2e-seeded-indycar-story',
      '/f1-academy/e2e-seeded-academy-story',
      '/exclusive/e2e-seeded-exclusive-story',
      '/feeder-series',
      '/formula-e',
      '/indycar',
      '/f1-academy',
    ]

    for (const variantPath of extraVariants) {
      const res = await page.goto(variantPath, { waitUntil: 'domcontentloaded' })
      expect(res?.status(), `Unexpected status on variant ${variantPath}`).toBe(200)
      await expect(page.locator('h1').first()).toContainText(/.+/)
      await assertVisualSanity(page, { mode: 'public' })
    }
  })

  test('completes an interactive reaction run in /games/lights-out', async ({ page }) => {
    await page.clock.install()
    await page.goto('/games/lights-out')

    await expect(page.locator('h1')).toContainText(/Lights Out/i)
    await page.getByRole('button', { name: /Start sequence/i }).click()
    await expect(page.getByRole('button', { name: /^GO!$/i })).toBeVisible()

    // Advance virtual clock past all 5 red lights (5 * 900ms) + max random hold (3500ms)
    await page.clock.runFor(9_000)
    await page.getByRole('button', { name: /^GO!$/i }).click()

    await expect(page.getByText(/^\d+\s*ms$/).first()).toBeVisible()
    await expect(page.getByText(/Personal best:/i)).toBeVisible()
    await expect(page.getByRole('button', { name: /Run again/i })).toBeVisible()
    await assertVisualSanity(page, { mode: 'public' })
  })

  test('completes a full quiz playthrough on /quiz/:slug and shows final score', async ({
    page,
  }) => {
    await page.goto(`/quiz/${E2E_SEED_TARGETS.quizSlug}`)
    await expect(page.locator('h1')).toContainText('Monaco Grand Prix Trivia')
    await expect(page.getByText('Question 1 of 2')).toBeVisible()

    await page.getByRole('button', { name: /Fairmont Hairpin/i }).click()
    await expect(page.getByText('Correct!')).toBeVisible()
    await page.getByRole('button', { name: /Next question/i }).click()

    await expect(page.getByText('Question 2 of 2')).toBeVisible()
    await page.getByRole('button', { name: /78 laps/i }).click()
    await expect(page.getByText('Correct!')).toBeVisible()
    await page.getByRole('button', { name: /See results/i }).click()

    await expect(page.getByText('Pole Position!')).toBeVisible()
    await expect(page.getByText('100%')).toBeVisible()
    await assertVisualSanity(page, { mode: 'public', skipHeadingCheck: true })
  })

  test('searches articles via /search, submits /contact, and toggles dark mode cleanly', async ({
    page,
  }) => {
    // 1. Search query flow
    await page.goto('/search?q=Monaco')
    await expect(page.locator('h1')).toContainText('Results for "Monaco"')
    await expect(page.getByText(/Monaco Grand Prix Strategy Breakdown/i)).toBeVisible()
    await assertVisualSanity(page, { mode: 'public' })

    // 2. Contact form submission
    await page.goto('/contact')
    await expect(page.locator('h1')).toHaveText('Contact')
    await page.getByPlaceholder('Your name').fill('E2E Test Reader')
    await page.getByPlaceholder('your@email.com').fill('reader@tfs.local')
    await page.locator('select').first().selectOption('feedback')
    await page.locator('select').nth(1).selectOption('search')
    await page
      .getByPlaceholder("Tell us what's on your mind...")
      .fill('Loving the Monaco technical strategy breakdowns!')
    await page.getByRole('button', { name: /^Submit$/i }).click()
    await expect(page.getByText('Thank you for your response.')).toBeVisible()
    await assertVisualSanity(page, { mode: 'public', skipHeadingCheck: true })

    // 3. Dark-mode toggle (desktop navbar button vs mobile drawer button)
    await page.goto('/')
    const initialDark = await page.evaluate(() =>
      document.documentElement.classList.contains('dark'),
    )
    const viewport = page.viewportSize()
    if (viewport && viewport.width < 768) {
      await page.getByRole('button', { name: /Open menu/i }).click()
      await page.getByRole('button', { name: /Dark mode|Light mode/i }).click()
      await page.getByRole('button', { name: /Close menu/i }).click()
    } else {
      await page.getByRole('button', { name: /Toggle dark mode/i }).click()
    }

    const toggledDark = await page.evaluate(() =>
      document.documentElement.classList.contains('dark'),
    )
    expect(toggledDark).toBe(!initialDark)
    await assertVisualSanity(page, { mode: 'public' })
  })

  test('serves a sent Sector Sweep issue in the browser and hides drafts', async ({ request }) => {
    const sent = await request.get(`/sector-sweep/issues/${E2E_SEED_TARGETS.sentNewsletterId}`)
    expect(sent.status()).toBe(200)
    expect(sent.headers()['content-type'] || '').toContain('text/html')
    const html = await sent.text()
    expect(html).toContain('Sector Sweep: Sent Edition')
    expect(html).toContain('This sent edition is on the web.')
    expect(html).not.toContain('View in browser')
    expect(html).not.toContain('unsubscribe?e=')

    const draft = await request.get(`/sector-sweep/issues/${E2E_SEED_TARGETS.newsletterId}`)
    expect(draft.status()).toBe(404)
  })
})
