import { SELF, env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import {
  ArticleDetailResponseSchema,
  ArticlesListResponseSchema,
  AuthMeResponseSchema,
  parseContract,
} from '../../src/lib/contracts'
import { extractSessionCookie, seedAdminUser } from './setup'

describe('Worker + D1 integration: auth, articles CRUD, prerender, and redirects', () => {
  it('authenticates an admin user, sets tfs_session, and validates GET /api/auth/me', async () => {
    const unauthMeRes = await SELF.fetch('https://thefastestsector.com/api/auth/me')
    expect(unauthMeRes.status).toBe(200)
    const unauthMe = parseContract(
      AuthMeResponseSchema,
      await unauthMeRes.json(),
      'GET /api/auth/me (anonymous)',
    )
    expect(unauthMe.user).toBeNull()

    const admin = await seedAdminUser()

    const badLoginRes = await SELF.fetch('https://thefastestsector.com/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: admin.email, password: 'wrong-password' }),
    })
    expect(badLoginRes.status).toBe(401)

    const loginRes = await SELF.fetch('https://thefastestsector.com/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: admin.email, password: admin.password }),
    })
    expect(loginRes.status).toBe(200)
    const cookie = extractSessionCookie(loginRes.headers.get('Set-Cookie'))
    expect(cookie).toMatch(/^tfs_session=.+\..+/)

    const loginJson = parseContract(
      AuthMeResponseSchema,
      await loginRes.json(),
      'POST /api/auth/login',
    )
    expect(loginJson.user).toMatchObject({
      uid: admin.id,
      email: admin.email,
      displayName: admin.displayName,
      role: 'admin',
    })

    const meRes = await SELF.fetch('https://thefastestsector.com/api/auth/me', {
      headers: { Cookie: cookie },
    })
    expect(meRes.status).toBe(200)
    const meJson = parseContract(
      AuthMeResponseSchema,
      await meRes.json(),
      'GET /api/auth/me (authenticated)',
    )
    expect(meJson.user?.email).toBe(admin.email)
    expect(meJson.user?.role).toBe('admin')
  })

  it('creates and publishes an article, prerenders /formula-1/:slug, and 301-redirects renamed slugs', async () => {
    const admin = await seedAdminUser()
    const loginRes = await SELF.fetch('https://thefastestsector.com/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: admin.email, password: admin.password }),
    })
    const cookie = extractSessionCookie(loginRes.headers.get('Set-Cookie'))

    const now = Date.now()
    const initialSlug = 'silverstone-aero-upgrade-analysis'
    const createRes = await SELF.fetch('https://thefastestsector.com/api/articles', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
      },
      body: JSON.stringify({
        title: 'Silverstone Aero Upgrade Analysis',
        slug: initialSlug,
        excerpt: 'Breaking down floor edge changes ahead of the British Grand Prix.',
        content: '<p>Teams arrived at Silverstone with revised floor fences and beam wings.</p>',
        featuredImage: '/tfs-logo.png',
        category: 'formula-1',
        contentType: 'news',
        tags: ['silverstone', 'tech'],
        author: 'Integration Admin',
        authorId: admin.id,
        status: 'published',
        featured: true,
        publishedAt: now,
      }),
    })
    expect(createRes.status).toBe(200)
    const created = (await createRes.json()) as { id: string }
    expect(created.id).toBeTruthy()

    // Validate detail response via GET /api/articles/:id and GET /api/articles/by-slug/:slug
    const detailRes = await SELF.fetch(`https://thefastestsector.com/api/articles/${created.id}`)
    expect(detailRes.status).toBe(200)
    const detail = parseContract(
      ArticleDetailResponseSchema,
      await detailRes.json(),
      'GET /api/articles/:id',
    )
    expect(detail.article.slug).toBe(initialSlug)
    expect(detail.article.status).toBe('published')

    const bySlugRes = await SELF.fetch(
      `https://thefastestsector.com/api/articles/by-slug/${initialSlug}`,
    )
    expect(bySlugRes.status).toBe(200)
    parseContract(
      ArticleDetailResponseSchema,
      await bySlugRes.json(),
      'GET /api/articles/by-slug/:slug',
    )

    // Validate list response via GET /api/articles (public and authenticated staff counts)
    const publicListRes = await SELF.fetch('https://thefastestsector.com/api/articles')
    expect(publicListRes.status).toBe(200)
    const publicList = parseContract(
      ArticlesListResponseSchema,
      await publicListRes.json(),
      'GET /api/articles (public)',
    )
    expect(publicList.articles.some((a) => a.id === created.id)).toBe(true)

    const staffListRes = await SELF.fetch('https://thefastestsector.com/api/articles', {
      headers: { Cookie: cookie },
    })
    expect(staffListRes.status).toBe(200)
    const staffList = parseContract(
      ArticlesListResponseSchema,
      await staffListRes.json(),
      'GET /api/articles (staff)',
    )
    expect(staffList.counts?.published).toBeGreaterThanOrEqual(1)

    // Fetch public article HTML and verify edge prerender tags & static fallback markup
    const htmlRes = await SELF.fetch(`https://thefastestsector.com/formula-1/${initialSlug}`, {
      redirect: 'manual',
    })
    expect(htmlRes.status).toBe(200)
    const html = await htmlRes.text()
    expect(html).toContain('<title>Silverstone Aero Upgrade Analysis — The Fastest Sector</title>')
    expect(html).toContain(
      '<meta property="og:title" content="Silverstone Aero Upgrade Analysis — The Fastest Sector" />',
    )
    expect(html).toContain(
      `<link rel="canonical" href="https://thefastestsector.com/formula-1/${initialSlug}" />`,
    )
    expect(html).toContain('class="tfs-static"')
    expect(html).toContain('Teams arrived at Silverstone with revised floor fences and beam wings.')

    // Rename article slug via PUT /api/articles/:id and verify 301 redirect from old slug
    const renamedSlug = 'british-gp-aero-upgrade-breakdown'
    const renameRes = await SELF.fetch(`https://thefastestsector.com/api/articles/${created.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
      },
      body: JSON.stringify({ slug: renamedSlug }),
    })
    expect(renameRes.status).toBe(200)
    // The public page is cached. A live purge drops it; this deletes that copy so the old slug can 301.
    await caches.default.delete(
      new Request(`https://thefastestsector.com/formula-1/${initialSlug}`, { method: 'GET' }),
    )

    const oldSlugRes = await SELF.fetch(`https://thefastestsector.com/formula-1/${initialSlug}`, {
      redirect: 'manual',
    })
    expect(oldSlugRes.status).toBe(301)
    expect(oldSlugRes.headers.get('Location')).toBe(
      `https://thefastestsector.com/formula-1/${renamedSlug}`,
    )

    const legacyArticleRes = await SELF.fetch(
      `https://thefastestsector.com/article/${initialSlug}`,
      { redirect: 'manual' },
    )
    expect(legacyArticleRes.status).toBe(301)
    expect(legacyArticleRes.headers.get('Location')).toBe(
      `https://thefastestsector.com/formula-1/${renamedSlug}`,
    )

    const newSlugRes = await SELF.fetch(`https://thefastestsector.com/formula-1/${renamedSlug}`, {
      redirect: 'manual',
    })
    expect(newSlugRes.status).toBe(200)
    const newHtml = await newSlugRes.text()
    expect(newHtml).toContain(
      `<link rel="canonical" href="https://thefastestsector.com/formula-1/${renamedSlug}" />`,
    )
  })

  it('enforces 410 Gone + noindex on retired WordPress/share URLs and 404 + noindex on unknown slugs', async () => {
    for (const retiredPath of ['/wp-login.php', '/tag/formula-1/', '/?share=twitter']) {
      const res = await SELF.fetch(`https://thefastestsector.com${retiredPath}`, {
        redirect: 'manual',
      })
      expect(res.status, `Expected 410 on ${retiredPath}`).toBe(410)
      expect(res.headers.get('X-Robots-Tag')).toContain('noindex')
    }

    const missingRes = await SELF.fetch(
      'https://thefastestsector.com/formula-1/nonexistent-slug',
      { redirect: 'manual' },
    )
    expect(missingRes.status).toBe(404)
    expect(missingRes.headers.get('X-Robots-Tag')).toContain('noindex')
    const missingHtml = await missingRes.text()
    expect(missingHtml).toContain('<meta name="robots" content="noindex" />')
  })

  it('returns a news article from the news list', async () => {
    const now = Date.now()
    await env.DB.prepare(
      `INSERT INTO articles
       (id, title, slug, excerpt, content, category, content_type, status, created_at, updated_at, published_at)
       VALUES (?, ?, ?, '', '<p>News.</p>', 'formula-1', 'news', 'published', ?, ?, ?)`,
    )
      .bind('news-list-story', 'News List Story', 'news-list-story', now, now, now)
      .run()

    const res = await SELF.fetch(
      'https://thefastestsector.com/api/articles?contentType=news&q=News%20List%20Story&limit=10',
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as { articles: { slug: string }[] }
    expect(body.articles.some((article) => article.slug === 'news-list-story')).toBe(true)
  })

  it('serves the saved stats response until the snapshot is replaced', async () => {
    const admin = await seedAdminUser()
    const loginRes = await SELF.fetch('https://thefastestsector.com/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: admin.email, password: admin.password }),
    })
    const cookie = extractSessionCookie(loginRes.headers.get('Set-Cookie'))
    const statsUrl = 'https://thefastestsector.com/api/stats/traffic?days=7'
    const first = await SELF.fetch(statsUrl, { headers: { Cookie: cookie } })
    expect(first.status).toBe(200)
    const firstBody = await first.json()

    const now = Date.now()
    await env.DB.prepare(
      `INSERT INTO page_views
       (id, path, article_slug, referrer, visitor_id, session_id, source, country, device, day, hour, created_at)
       VALUES (?, '/about', '', '', 'stats-visitor', 'stats-session', '(direct)', 'IE', 'desktop', '2026-12-01', 12, ?)`,
    )
      .bind('stats-view-1', now)
      .run()

    const second = await SELF.fetch(statsUrl, { headers: { Cookie: cookie } })
    expect(second.status).toBe(200)
    expect(await second.json()).toEqual(firstBody)
  })

  it('serves a saved public page on the second GET and does not let HEAD empty it', async () => {
    const now = Date.now()
    await env.DB.prepare(
      `INSERT INTO articles
       (id, title, slug, excerpt, content, category, content_type, status, created_at, updated_at, published_at)
       VALUES (?, ?, ?, '', '<p>Cached.</p>', 'formula-1', 'news', 'published', ?, ?, ?)`,
    )
      .bind('cache-title-story', 'Cache Title Original', 'cache-title-story', now, now, now)
      .run()

    const page = 'https://thefastestsector.com/?cacheProbe=cache-title'
    const first = await SELF.fetch(page)
    const firstHtml = await first.text()
    expect(firstHtml).toContain('Cache Title Original')

    await env.DB.prepare(`UPDATE articles SET title = 'Cache Title Changed' WHERE id = ?`)
      .bind('cache-title-story')
      .run()

    const head = await SELF.fetch(page, { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')

    const second = await SELF.fetch(page)
    const secondHtml = await second.text()
    expect(secondHtml).toContain('Cache Title Original')
    expect(secondHtml).not.toContain('Cache Title Changed')
  })
})
