import {
  SELF,
  createExecutionContext,
  createScheduledController,
  env,
  waitOnExecutionContext,
} from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ScheduleResponseSchema,
  StandingsResponseSchema,
  parseContract,
} from '../../src/lib/contracts'
import worker from '../index'
import { extractSessionCookie, seedAdminUser } from './setup'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Worker + D1 integration: feeds, R2 media, auth guards, and scheduled cron', () => {
  it('generates a valid /sitemap.xml including published articles', async () => {
    const admin = await seedAdminUser()
    const loginRes = await SELF.fetch('https://thefastestsector.com/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: admin.email, password: admin.password }),
    })
    const cookie = extractSessionCookie(loginRes.headers.get('Set-Cookie'))

    const slug = 'monza-qualifying-telemetry-deep-dive'
    const now = Date.now()
    const createRes = await SELF.fetch('https://thefastestsector.com/api/articles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        title: 'Monza Qualifying Telemetry Deep Dive',
        slug,
        excerpt: 'Low-drag rear wings made the difference in Q3.',
        content: '<p>Full telemetry comparison through Ascari and Parabolica.</p>',
        featuredImage: '/tfs-logo.png',
        category: 'formula-1',
        contentType: 'news',
        status: 'published',
        publishedAt: now,
      }),
    })
    expect(createRes.status).toBe(200)

    // Use localhost origin on sitemap check so edge Cache API across test runs cannot collide
    const sitemapRes = await SELF.fetch('http://localhost:4173/sitemap.xml')
    expect(sitemapRes.status).toBe(200)
    expect(sitemapRes.headers.get('Content-Type')).toContain('application/xml')
    const sitemapXml = await sitemapRes.text()
    expect(sitemapXml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')
    expect(sitemapXml).toContain(`https://thefastestsector.com/formula-1/${slug}`)
  })

  it('uploads and serves R2 media via /media/:key while rejecting .. path traversal with 404', async () => {
    const admin = await seedAdminUser()
    const loginRes = await SELF.fetch('https://thefastestsector.com/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: admin.email, password: admin.password }),
    })
    const cookie = extractSessionCookie(loginRes.headers.get('Set-Cookie'))

    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
    const form = new FormData()
    form.set('file', new File([pngBytes], 'paddock-photo.png', { type: 'image/png' }))

    const uploadRes = await SELF.fetch('https://thefastestsector.com/api/upload', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: form,
    })
    expect(uploadRes.status).toBe(200)
    const uploaded = (await uploadRes.json()) as { url: string }
    expect(uploaded.url).toMatch(/^\/media\/images\/\d+_paddock-photo\.png$/)

    const mediaRes = await SELF.fetch(`https://thefastestsector.com${uploaded.url}`)
    expect(mediaRes.status).toBe(200)
    expect(mediaRes.headers.get('Content-Type')).toBe('image/png')
    expect(new Uint8Array(await mediaRes.arrayBuffer())).toEqual(pngBytes)

    // Encoded .. traversal attempts must be rejected with 404 before touching R2
    for (const traversal of [
      '/media/..%2Fsecret.txt',
      '/media/images%2F..%2F..%2Fsecret.txt',
      '/media/%2e%2e/secret.txt',
    ]) {
      const badRes = await SELF.fetch(`https://thefastestsector.com${traversal}`)
      expect(badRes.status, `Expected 404 on ${traversal}`).toBe(404)
    }
  })

  it('enforces 401 Unauthorized on protected staff API routes when unauthenticated', async () => {
    const protectedRequests: Array<{ path: string; method: string; body?: string }> = [
      { path: '/api/users', method: 'GET' },
      {
        path: '/api/articles',
        method: 'POST',
        body: JSON.stringify({ title: 'Unauthorized', slug: 'unauthorized' }),
      },
      { path: '/api/articles/some-id', method: 'DELETE' },
      { path: '/api/ads', method: 'GET' },
      { path: '/api/ads/config', method: 'GET' },
      { path: '/api/ads/config', method: 'PUT', body: JSON.stringify({}) },
      { path: '/api/newsletters', method: 'GET' },
      { path: '/api/settings', method: 'PUT', body: JSON.stringify({}) },
      { path: '/api/upload', method: 'POST' },
    ]

    for (const req of protectedRequests) {
      const res = await SELF.fetch(`https://thefastestsector.com${req.path}`, {
        method: req.method,
        headers: req.body ? { 'Content-Type': 'application/json' } : undefined,
        body: req.body,
      })
      expect(res.status, `Expected 401 on ${req.method} ${req.path}`).toBe(401)
    }
  })

  it('runs scheduled() cron to auto-publish due articles and serves validated schedule & F1 standings snapshots', async () => {
    const now = Date.now()

    // Seed a due scheduled article and a future scheduled article
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO articles
         (id, title, slug, excerpt, content, category, content_type, status, scheduled_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'formula-1', 'news', 'scheduled', ?, ?, ?)`,
      ).bind(
        'due-scheduled-1',
        'Scheduled Embargoed Release',
        'scheduled-embargoed-release',
        'Embargo lifted.',
        '<p>Embargoed content now live.</p>',
        now - 60_000,
        now - 120_000,
        now - 120_000,
      ),
      env.DB.prepare(
        `INSERT INTO articles
         (id, title, slug, excerpt, content, category, content_type, status, scheduled_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'formula-1', 'news', 'scheduled', ?, ?, ?)`,
      ).bind(
        'future-scheduled-1',
        'Future Embargoed Release',
        'future-embargoed-release',
        'Still under embargo.',
        '<p>Not yet published.</p>',
        now + 3_600_000,
        now,
        now,
      ),
    ])

    // Seed fresh schedule & standings snapshots in D1 so cron preserves them deterministically
    const seededEvents = [
      {
        id: 'f1-2026-monaco',
        name: 'Monaco Grand Prix',
        circuit: 'Circuit de Monaco',
        location: 'Monte Carlo',
        country: 'Monaco',
        countryCode: 'MC',
        date: '2026-05-22',
        endDate: '2026-05-24',
        series: 'f1',
        round: 8,
        status: 'upcoming',
      },
    ]
    const seededSources = {
      f1: {
        ok: true,
        source: 'https://api.jolpi.ca/ergast/f1/2026',
        count: 1,
        syncedAt: now,
      },
    }
    await env.DB.prepare(
      `INSERT INTO schedule_snapshot (id, events_json, sources_json, synced_at)
       VALUES ('live', ?, ?, ?)`,
    )
      .bind(JSON.stringify(seededEvents), JSON.stringify(seededSources), now)
      .run()

    const standingsSeriesList = ['f1', 'f2', 'f3', 'f1-academy', 'formula-e', 'indycar'] as const
    for (const series of standingsSeriesList) {
      const payload = {
        season: '2026',
        round: '5',
        drivers: [
          {
            position: 1,
            name: 'Max Verstappen',
            team: 'Red Bull',
            nationality: 'Dutch',
            points: 118,
            wins: 3,
            code: 'VER',
          },
        ],
        constructors: [
          {
            position: 1,
            name: 'McLaren',
            nationality: 'British',
            points: 195,
            wins: 2,
          },
        ],
        fetchedAt: now,
        source: `https://example.test/standings/${series}`,
      }
      await env.DB.prepare(
        `INSERT INTO standings_snapshot (series, data_json, fetched_at) VALUES (?, ?, ?)`,
      )
        .bind(series, JSON.stringify(payload), now)
        .run()
    }

    // Intercept any outbound fetch inside scheduled() so tests never hit live external websites
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const reqUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      return new Response(`Blocked external fetch in test: ${reqUrl}`, { status: 503 })
    })

    const controller = createScheduledController({ cron: '0 6 * * *', scheduledTime: now })
    const ctx = createExecutionContext()
    await worker.scheduled(controller, env, ctx)
    await waitOnExecutionContext(ctx)

    // Verify due article auto-published while future scheduled article remained scheduled
    const dueRow = await env.DB.prepare('SELECT status, published_at FROM articles WHERE id = ?')
      .bind('due-scheduled-1')
      .first<{ status: string; published_at: number | null }>()
    expect(dueRow?.status).toBe('published')
    expect(dueRow?.published_at).toBe(now - 60_000)

    const futureRow = await env.DB.prepare('SELECT status, published_at FROM articles WHERE id = ?')
      .bind('future-scheduled-1')
      .first<{ status: string; published_at: number | null }>()
    expect(futureRow?.status).toBe('scheduled')
    expect(futureRow?.published_at).toBeNull()

    // Validate /api/schedule and /api/standings?series=f1 against Zod contracts
    const scheduleRes = await SELF.fetch('https://thefastestsector.com/api/schedule')
    expect(scheduleRes.status).toBe(200)
    const scheduleData = parseContract(
      ScheduleResponseSchema,
      await scheduleRes.json(),
      'GET /api/schedule',
    )
    expect(scheduleData.events.length).toBeGreaterThanOrEqual(1)
    expect(scheduleData.events.some((e) => e.id === 'f1-2026-monaco' && e.name === 'Monaco Grand Prix')).toBe(true)

    const standingsRes = await SELF.fetch('https://thefastestsector.com/api/standings?series=f1')
    expect(standingsRes.status).toBe(200)
    const standingsData = parseContract(
      StandingsResponseSchema,
      await standingsRes.json(),
      'GET /api/standings?series=f1',
    )
    expect(standingsData.drivers).toHaveLength(1)
    expect(standingsData.drivers[0]?.name).toBe('Max Verstappen')
    expect(standingsData.stale).toBe(false)
  })

  it('publishes due articles on the frequent cron without refreshing external feeds', async () => {
    const now = Date.now()
    await env.DB.prepare(
      `INSERT INTO articles
       (id, title, slug, excerpt, content, category, content_type, status, scheduled_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'formula-1', 'news', 'scheduled', ?, ?, ?)`,
    )
      .bind(
        'due-scheduled-frequent',
        'Frequent Cron Release',
        'frequent-cron-release',
        'Due now.',
        '<p>Should publish without a feed refresh.</p>',
        now - 30_000,
        now,
        now,
      )
      .run()

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const reqUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      return new Response(`Blocked external fetch in test: ${reqUrl}`, { status: 503 })
    })

    const controller = createScheduledController({ cron: '*/5 * * * *', scheduledTime: now })
    const ctx = createExecutionContext()
    await worker.scheduled(controller, env, ctx)
    await waitOnExecutionContext(ctx)

    expect(fetchSpy).not.toHaveBeenCalled()
    const row = await env.DB.prepare('SELECT status, published_at FROM articles WHERE id = ?')
      .bind('due-scheduled-frequent')
      .first<{ status: string; published_at: number | null }>()
    expect(row?.status).toBe('published')
    expect(row?.published_at).toBe(now - 30_000)
  })

  it('leaves a scheduled article unpublished until the clock passes, then publishes it on the next read', async () => {
    const publishAt = Date.now() + 1_500
    await env.DB.prepare(
      `INSERT INTO articles
       (id, title, slug, excerpt, content, category, content_type, status, scheduled_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'formula-1', 'news', 'scheduled', ?, ?, ?)`,
    )
      .bind(
        'wall-clock-embargo',
        'Wall Clock Embargo',
        'wall-clock-embargo',
        'Not live yet.',
        '<p>Embargoed until the scheduled second.</p>',
        publishAt,
        publishAt,
        publishAt,
      )
      .run()

    const early = await SELF.fetch('https://thefastestsector.com/formula-1/wall-clock-embargo')
    expect(early.status).toBe(404)
    const hidden = await env.DB.prepare('SELECT status FROM articles WHERE id = ?')
      .bind('wall-clock-embargo')
      .first<{ status: string }>()
    expect(hidden?.status).toBe('scheduled')

    const remaining = publishAt - Date.now()
    if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining + 250))

    const live = await SELF.fetch('https://thefastestsector.com/formula-1/wall-clock-embargo')
    expect(live.status).toBe(200)
    const published = await env.DB.prepare('SELECT status, published_at FROM articles WHERE id = ?')
      .bind('wall-clock-embargo')
      .first<{ status: string; published_at: number | null }>()
    expect(published?.status).toBe('published')
    expect(published?.published_at).toBe(publishAt)
  })

  it('normalizes newsletter subscriptions and editions to a single Sector Sweep list', async () => {
    const admin = await seedAdminUser()
    const loginRes = await SELF.fetch('https://thefastestsector.com/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: admin.email, password: admin.password }),
    })
    const cookie = extractSessionCookie(loginRes.headers.get('Set-Cookie'))

    // Subscribe with a legacy edition value; Worker should normalize it to 'all'
    const subRes = await SELF.fetch('https://thefastestsector.com/api/newsletter/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'fan@example.com',
        source: 'sector-sweep',
        edition: 'f1',
      }),
    })
    expect(subRes.status).toBe(200)

    const subsRes = await SELF.fetch('https://thefastestsector.com/api/newsletter-subscribers', {
      headers: { Cookie: cookie },
    })
    expect(subsRes.status).toBe(200)
    const subsData = (await subsRes.json()) as {
      subscribers: Array<{ email: string; source: string; edition: string; status: string }>
    }
    const fan = subsData.subscribers.find((s) => s.email === 'fan@example.com')
    expect(fan).toMatchObject({
      email: 'fan@example.com',
      source: 'sector-sweep',
      edition: 'all',
      status: 'active',
    })

    // Creating or updating a newsletter always persists edition = 'all'
    const createRes = await SELF.fetch('https://thefastestsector.com/api/newsletters', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        subject: 'Sector Sweep — Monthly Digest',
        previewText: 'All series in one email',
        content: '<p>Single newsletter body</p>',
        edition: 'indycar',
        status: 'draft',
      }),
    })
    expect(createRes.status).toBe(200)
    const { id: newsletterId } = (await createRes.json()) as { id: string }

    const patchRes = await SELF.fetch(`https://thefastestsector.com/api/newsletters/${newsletterId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        subject: 'Sector Sweep — Updated Digest',
        edition: 'formula-e',
      }),
    })
    expect(patchRes.status).toBe(200)

    const getRes = await SELF.fetch(`https://thefastestsector.com/api/newsletters/${newsletterId}`, {
      headers: { Cookie: cookie },
    })
    expect(getRes.status).toBe(200)
    const { newsletter } = (await getRes.json()) as {
      newsletter: { subject: string; edition: string }
    }
    expect(newsletter.subject).toBe('Sector Sweep — Updated Digest')
    expect(newsletter.edition).toBe('all')
  })
})
