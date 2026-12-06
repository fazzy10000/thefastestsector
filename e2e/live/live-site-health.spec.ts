import {
  ArticlesListResponseSchema,
  ScheduleResponseSchema,
  SiteSettingsResponseSchema,
  StandingsResponseSchema,
  parseContract,
} from '../../src/lib/contracts'
import { assertVisualSanity, expect, test } from '../fixtures/health'

/**
 * 100% read-only synthetic production monitor for https://thefastestsector.com.
 * Never mutates D1 or R2; sends TFS-SyntheticMonitorBot/1.0 UA so isBotRequest()
 * excludes monitor traffic from reader analytics.
 */
test.describe('Live production health, API contracts, SEO prerender, and security', () => {
  test('renders key public routes, top article click-through, and dark-mode toggle with visual sanity', async ({
    page,
  }) => {
    test.setTimeout(150_000)

    const homeRes = await page.goto('/', { waitUntil: 'domcontentloaded' })
    expect(homeRes?.status(), 'Expected HTTP 200 on live homepage /').toBe(200)
    await assertVisualSanity(page, { mode: 'public' })
    await expect(page.locator('main')).toMatchAriaSnapshot(`
      - main:
        - heading /The Fastest Sector/ [level=1]
        - heading "Latest News" [level=2]
    `)

    // Discover and click through to a live published article from the homepage
    const firstArticleHref = await page
      .locator(
        'main a[href^="/formula-1/"], main a[href^="/feeder-series/"], main a[href^="/formula-e/"], main a[href^="/indycar/"], main a[href^="/f1-academy/"], main a[href^="/exclusive/"]',
      )
      .evaluateAll((links) => {
        for (const el of links) {
          const href = el.getAttribute('href') || ''
          const parts = href.split('/').filter(Boolean)
          if (
            parts.length === 2 &&
            !['drivers', 'teams', 'races', 'standings', 'calendar', 'archive'].includes(parts[1]!)
          ) {
            return href
          }
        }
        return null
      })

    expect(firstArticleHref, 'Expected at least one live article link on /').toBeTruthy()
    const articleRes = await page.goto(firstArticleHref!, { waitUntil: 'domcontentloaded' })
    expect(articleRes?.status()).toBe(200)
    await expect(page.locator('h1').first()).toContainText(/.+/)
    await assertVisualSanity(page, { mode: 'public' })

    const liveRoutes: Array<{ path: string; heading: RegExp }> = [
      { path: '/standings', heading: /Championship Standings/i },
      { path: '/schedule', heading: /Race Schedule/i },
      { path: '/quizzes', heading: /^Quizzes$/i },
      { path: '/games', heading: /^Games$/i },
      { path: '/interactive', heading: /^Interactive$/i },
      { path: '/formula-1', heading: /^Formula 1$/i },
      { path: '/search?q=formula', heading: /Results for "formula"/i },
      { path: '/about', heading: /Meet the Team/i },
      { path: '/policies', heading: /^Policies$/i },
    ]

    for (const route of liveRoutes) {
      const res = await page.goto(route.path, { waitUntil: 'domcontentloaded' })
      expect(res?.status(), `Expected HTTP 200 on ${route.path}`).toBe(200)
      await expect(page.locator('h1').first()).toContainText(route.heading)
      await assertVisualSanity(page, { mode: 'public' })
    }

    // Verify dark-mode toggle flips html.dark without layout or visual regressions
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    const beforeDark = await page.evaluate(() =>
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
    const afterDark = await page.evaluate(() =>
      document.documentElement.classList.contains('dark'),
    )
    expect(afterDark).toBe(!beforeDark)
    await assertVisualSanity(page, { mode: 'public' })
  })

  test('validates live /api/* contracts and cron snapshot freshness', async ({ request }) => {
    const articlesRes = await request.get('/api/articles?status=published')
    expect(articlesRes.status(), 'Expected 200 on GET /api/articles?status=published').toBe(200)
    const articlesData = parseContract(
      ArticlesListResponseSchema,
      await articlesRes.json(),
      'GET /api/articles?status=published',
    )
    expect(articlesData.articles.length).toBeGreaterThan(0)

    const scheduleRes = await request.get('/api/schedule')
    expect(scheduleRes.status(), 'Expected 200 on GET /api/schedule').toBe(200)
    const scheduleData = parseContract(
      ScheduleResponseSchema,
      await scheduleRes.json(),
      'GET /api/schedule',
    )
    expect(scheduleData.events.length).toBeGreaterThan(0)
    expect(scheduleData.syncedAt).not.toBeNull()

    const f1StandingsRes = await request.get('/api/standings?series=f1')
    const standingsRes =
      f1StandingsRes.status() === 400
        ? await request.get('/api/standings?series=f2')
        : f1StandingsRes
    expect(standingsRes.status(), 'Expected 200 on GET /api/standings').toBe(200)
    const standingsData = parseContract(
      StandingsResponseSchema,
      await standingsRes.json(),
      'GET /api/standings',
    )
    expect(standingsData.drivers.length).toBeGreaterThan(0)
  })

  test('verifies edge security guards (410 retired WordPress, 401 staff APIs) and site settings contract', async ({
    request,
  }) => {
    for (const retired of ['/wp-login.php', '/tag/formula-1/', '/?share=twitter']) {
      const res = await request.get(retired, { maxRedirects: 0 })
      expect(res.status(), `Expected 410 on ${retired}`).toBe(410)
      expect(res.headers()['x-robots-tag']).toContain('noindex')
    }

    for (const staffEndpoint of ['/api/users', '/api/ads', '/api/newsletters']) {
      const res = await request.get(staffEndpoint)
      expect(res.status(), `Expected 401 on ${staffEndpoint}`).toBe(401)
    }

    const settingsRes = await request.get('/api/settings')
    expect(settingsRes.status(), 'Expected 200 on GET /api/settings').toBe(200)
    const settingsData = parseContract(
      SiteSettingsResponseSchema,
      await settingsRes.json(),
      'GET /api/settings',
    )
    expect(settingsData.settings.siteName.trim().length).toBeGreaterThan(0)
  })

  test('verifies Googlebot edge prerender tags, the sitemap, and 404 noindex headers', async ({
    request,
    page,
  }) => {
    const unknownArticleRes = await request.get(
      '/formula-1/nonexistent-live-synthetic-monitor-slug-404',
      { maxRedirects: 0 },
    )
    expect(unknownArticleRes.status()).toBe(404)
    expect(unknownArticleRes.headers()['x-robots-tag']).toContain('noindex')

    const sitemapRes = await request.get('/sitemap.xml')
    expect(sitemapRes.status(), 'Expected 200 on /sitemap.xml').toBe(200)
    expect(sitemapRes.headers()['content-type']).toContain('xml')
    const sitemapXml = await sitemapRes.text()
    expect(sitemapXml).toContain('<urlset')
    expect(sitemapXml).toContain('<loc>')

    // 3. Googlebot edge prerender verification on a live published article
    const articlesRes = await request.get('/api/articles?status=published&limit=1')
    expect(articlesRes.status()).toBe(200)
    const listData = parseContract(
      ArticlesListResponseSchema,
      await articlesRes.json(),
      'GET /api/articles?status=published&limit=1',
    )
    const topArticle = listData.articles[0]
    expect(topArticle, 'Expected at least one published article for Googlebot check').toBeTruthy()

    const articlePath = `/${topArticle!.category}/${topArticle!.slug}`
    const botRes = await request.get(articlePath, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      },
    })
    expect(botRes.status()).toBe(200)
    const botHtml = await botRes.text()
    expect(botHtml).toMatch(/<title>[^<]+<\/title>/i)
    expect(botHtml).toMatch(/<meta\s+property="og:title"\s+content="[^"]+"/i)
    expect(botHtml).toMatch(/<link\s+rel="canonical"\s+href="https?:\/\/[^"]+"/i)
    expect(botHtml).toContain('class="tfs-static"')

    // 4. Optional read-only admin session verification when secrets are configured
    const adminEmail = process.env.LIVE_ADMIN_EMAIL
    const adminPassword = process.env.LIVE_ADMIN_PASSWORD
    if (!adminEmail || !adminPassword) {
      return
    }

    await page.goto('/admin/login')
    await page.getByPlaceholder('admin@example.com').fill(adminEmail)
    await page.getByPlaceholder('Your password').fill(adminPassword)
    await page.getByRole('button', { name: /^Sign In$/i }).click()
    await expect(page).toHaveURL(/\/admin$/)
    await expect(page.locator('h1')).toHaveText('Dashboard')
    await assertVisualSanity(page, { mode: 'admin' })
  })
})
