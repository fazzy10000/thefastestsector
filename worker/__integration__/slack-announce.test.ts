import {
  SELF,
  createExecutionContext,
  createScheduledController,
  env,
  waitOnExecutionContext,
} from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Env } from '../env'
import worker from '../index'
import { extractSessionCookie, seedAdminUser } from './setup'

const FAKE_WEBHOOK = 'https://hooks.example.test/services/fake'

afterEach(() => {
  vi.restoreAllMocks()
})

function workerEnv(overrides: Partial<Env> = {}): Env {
  return { ...(env as unknown as Env), ...overrides }
}

function withWebhook(overrides: Partial<Env> = {}): Env {
  return workerEnv({ SLACK_ARTICLE_WEBHOOK_URL: FAKE_WEBHOOK, ...overrides })
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.toString()
  return input.url
}

function installFetchSpy(statusForSlack = 200) {
  const bodies: string[] = []
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = requestUrl(input)
    if (url.startsWith(FAKE_WEBHOOK)) {
      bodies.push(typeof init?.body === 'string' ? init.body : '')
      return new Response('ok', { status: statusForSlack })
    }
    return new Response('blocked', { status: 503 })
  })
  return { spy, bodies }
}

async function insertArticle(row: {
  id: string
  title: string
  slug: string
  excerpt: string
  author?: string
  status: string
  scheduledAt?: number | null
  publishedAt?: number | null
}) {
  const now = Date.now()
  await env.DB.prepare(
    `INSERT INTO articles
     (id, title, slug, excerpt, content, category, content_type, author, status, scheduled_at, created_at, updated_at, published_at)
     VALUES (?, ?, ?, ?, '<p>Body</p>', 'formula-1', 'news', ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      row.id,
      row.title,
      row.slug,
      row.excerpt,
      row.author ?? 'Ada',
      row.status,
      row.scheduledAt ?? null,
      now,
      now,
      row.publishedAt ?? null,
    )
    .run()
}

async function slackRow(id: string) {
  return env.DB.prepare(
    `SELECT status, slack_pending, slack_notified_at, slack_claimed_at FROM articles WHERE id = ?`,
  )
    .bind(id)
    .first<{
      status: string
      slack_pending: number
      slack_notified_at: number | null
      slack_claimed_at: number | null
    }>()
}

async function runCron(target: Env) {
  const ctx = createExecutionContext()
  await worker.scheduled(createScheduledController({ cron: '*/5 * * * *', scheduledTime: Date.now() }), target, ctx)
  await waitOnExecutionContext(ctx)
}

describe('Slack announce on publish', () => {
  it('posts a due scheduled article once with the public link', async () => {
    const now = Date.now()
    await insertArticle({
      id: 'slack-due-1',
      title: 'Podium & Points',
      slug: 'slack-podium-points',
      excerpt: 'Hello <b>grid</b> & points',
      author: 'Ada',
      status: 'scheduled',
      scheduledAt: now - 5_000,
    })
    await insertArticle({
      id: 'slack-future-1',
      title: 'Still embargoed',
      slug: 'slack-still-embargoed',
      excerpt: 'Not yet.',
      status: 'scheduled',
      scheduledAt: now + 86_400_000,
    })

    const { bodies } = installFetchSpy()
    await runCron(withWebhook())

    expect(bodies).toHaveLength(1)
    const payload = JSON.parse(bodies[0]) as { text: string; unfurl_links: boolean; unfurl_media: boolean }
    expect(payload.unfurl_links).toBe(true)
    expect(payload.unfurl_media).toBe(true)
    expect(payload.text).toContain('https://thefastestsector.com/formula-1/slack-podium-points')
    expect(payload.text).toContain('Podium &amp; Points')
    expect(payload.text).toContain('Hello grid &amp; points')
    expect(payload.text).toContain('By Ada')
    expect(payload.text).not.toContain('<b>')

    const posted = await slackRow('slack-due-1')
    expect(posted?.status).toBe('published')
    expect(posted?.slack_pending).toBe(0)
    expect(posted?.slack_notified_at).not.toBeNull()

    const future = await slackRow('slack-future-1')
    expect(future?.status).toBe('scheduled')
    expect(future?.slack_pending).toBe(0)

    await runCron(withWebhook())
    expect(bodies).toHaveLength(1)
  })

  it('does not post articles that were already published', async () => {
    await insertArticle({
      id: 'slack-already-live',
      title: 'Already live',
      slug: 'slack-already-live',
      excerpt: 'Old story.',
      status: 'published',
      publishedAt: Date.now(),
    })
    const { bodies } = installFetchSpy()
    await runCron(withWebhook())
    expect(bodies).toHaveLength(0)
    const row = await slackRow('slack-already-live')
    expect(row?.slack_pending).toBe(0)
    expect(row?.slack_notified_at).toBeNull()
  })

  it('publishes without posting when the webhook secret is missing', async () => {
    await insertArticle({
      id: 'slack-no-secret',
      title: 'No secret',
      slug: 'slack-no-secret',
      excerpt: 'Quiet.',
      status: 'scheduled',
      scheduledAt: Date.now() - 1_000,
    })
    const { bodies } = installFetchSpy()
    await runCron(workerEnv())
    expect(bodies).toHaveLength(0)
    const row = await slackRow('slack-no-secret')
    expect(row?.status).toBe('published')
    expect(row?.slack_pending).toBe(0)
    expect(row?.slack_notified_at).toBeNull()
  })

  it('does not post from staging even when a webhook is set', async () => {
    await insertArticle({
      id: 'slack-staging',
      title: 'Staging story',
      slug: 'slack-staging-story',
      excerpt: 'Stay quiet.',
      status: 'scheduled',
      scheduledAt: Date.now() - 1_000,
    })
    const { bodies } = installFetchSpy()
    await runCron(withWebhook({ APP_ENV: 'staging' }))
    expect(bodies).toHaveLength(0)
    const row = await slackRow('slack-staging')
    expect(row?.status).toBe('published')
    expect(row?.slack_pending).toBe(0)
  })

  it('keeps the article published when Slack fails, then retries once', async () => {
    await insertArticle({
      id: 'slack-retry',
      title: 'Retry me',
      slug: 'slack-retry-me',
      excerpt: 'Second try.',
      status: 'scheduled',
      scheduledAt: Date.now() - 1_000,
    })
    const first = installFetchSpy(500)
    await runCron(withWebhook())
    expect(first.bodies).toHaveLength(1)
    const failed = await slackRow('slack-retry')
    expect(failed?.status).toBe('published')
    expect(failed?.slack_pending).toBe(1)
    expect(failed?.slack_notified_at).toBeNull()
    expect(failed?.slack_claimed_at).toBeNull()

    vi.restoreAllMocks()
    const second = installFetchSpy(200)
    await runCron(withWebhook())
    expect(second.bodies).toHaveLength(1)
    const posted = await slackRow('slack-retry')
    expect(posted?.slack_pending).toBe(0)
    expect(posted?.slack_notified_at).not.toBeNull()
  })

  it('posts once when two cron runs overlap', async () => {
    await insertArticle({
      id: 'slack-overlap',
      title: 'Overlap',
      slug: 'slack-overlap',
      excerpt: 'One message.',
      status: 'scheduled',
      scheduledAt: Date.now() - 1_000,
    })
    const bodies: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = requestUrl(input)
      if (url.startsWith(FAKE_WEBHOOK)) {
        bodies.push(typeof init?.body === 'string' ? init.body : '')
        await new Promise((resolve) => setTimeout(resolve, 50))
        return new Response('ok', { status: 200 })
      }
      return new Response('blocked', { status: 503 })
    })
    const target = withWebhook()
    const ctxA = createExecutionContext()
    const ctxB = createExecutionContext()
    await Promise.all([
      worker.scheduled(createScheduledController({ cron: '*/5 * * * *', scheduledTime: Date.now() }), target, ctxA),
      worker.scheduled(createScheduledController({ cron: '*/5 * * * *', scheduledTime: Date.now() }), target, ctxB),
    ])
    await Promise.all([waitOnExecutionContext(ctxA), waitOnExecutionContext(ctxB)])
    expect(bodies).toHaveLength(1)
    const row = await slackRow('slack-overlap')
    expect(row?.status).toBe('published')
    expect(row?.slack_notified_at).not.toBeNull()
  })

  it('posts when an editor publishes now, and not when they edit or save a draft', async () => {
    const admin = await seedAdminUser({ id: 'slack-admin', email: 'slack-admin@tfs.local' })
    const loginRes = await SELF.fetch('https://thefastestsector.com/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: admin.email, password: admin.password }),
    })
    const cookie = extractSessionCookie(loginRes.headers.get('Set-Cookie'))

    const { bodies } = installFetchSpy()
    const draftCtx = createExecutionContext()
    const draftRes = await worker.fetch(
      new Request('https://thefastestsector.com/api/articles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          title: 'Draft only',
          slug: 'slack-draft-only',
          excerpt: 'Not live.',
          content: '<p>Draft</p>',
          category: 'formula-1',
          author: 'Ada',
          status: 'draft',
        }),
      }),
      withWebhook(),
      draftCtx,
    )
    await waitOnExecutionContext(draftCtx)
    expect(draftRes.status).toBe(200)
    expect(bodies).toHaveLength(0)

    const publishCtx = createExecutionContext()
    const publishRes = await worker.fetch(
      new Request('https://thefastestsector.com/api/articles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          title: 'Live now',
          slug: 'slack-live-now',
          excerpt: 'On the site.',
          content: '<p>Live</p>',
          category: 'formula-1',
          author: 'Ada',
          status: 'published',
        }),
      }),
      withWebhook(),
      publishCtx,
    )
    await waitOnExecutionContext(publishCtx)
    expect(publishRes.status).toBe(200)
    const created = (await publishRes.json()) as { id: string }
    expect(bodies).toHaveLength(1)
    const payload = JSON.parse(bodies[0]) as { text: string }
    expect(payload.text).toContain('https://thefastestsector.com/formula-1/slack-live-now')
    expect(payload.text).toContain('Live now')

    const editCtx = createExecutionContext()
    const editRes = await worker.fetch(
      new Request(`https://thefastestsector.com/api/articles/${created.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ title: 'Live now, edited' }),
      }),
      withWebhook(),
      editCtx,
    )
    await waitOnExecutionContext(editCtx)
    expect(editRes.status).toBe(200)
    expect(bodies).toHaveLength(1)

    const scheduledCtx = createExecutionContext()
    const scheduledRes = await worker.fetch(
      new Request('https://thefastestsector.com/api/articles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          title: 'Later',
          slug: 'slack-later',
          excerpt: 'Wait.',
          content: '<p>Later</p>',
          category: 'formula-1',
          author: 'Ada',
          status: 'scheduled',
          scheduledAt: Date.now() + 86_400_000,
        }),
      }),
      withWebhook(),
      scheduledCtx,
    )
    await waitOnExecutionContext(scheduledCtx)
    expect(scheduledRes.status).toBe(200)
    expect(bodies).toHaveLength(1)
  })

  it('posts when a draft is published from the editor', async () => {
    const admin = await seedAdminUser({ id: 'slack-admin-2', email: 'slack-admin-2@tfs.local' })
    const loginRes = await SELF.fetch('https://thefastestsector.com/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: admin.email, password: admin.password }),
    })
    const cookie = extractSessionCookie(loginRes.headers.get('Set-Cookie'))
    const createRes = await SELF.fetch('https://thefastestsector.com/api/articles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        title: 'Review copy',
        slug: 'slack-review-copy',
        excerpt: 'Ready.',
        content: '<p>Ready</p>',
        category: 'formula-1',
        author: 'Ada',
        status: 'draft',
      }),
    })
    expect(createRes.status).toBe(200)
    const created = (await createRes.json()) as { id: string }

    const { bodies } = installFetchSpy()
    const ctx = createExecutionContext()
    const patchRes = await worker.fetch(
      new Request(`https://thefastestsector.com/api/articles/${created.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ status: 'published' }),
      }),
      withWebhook(),
      ctx,
    )
    await waitOnExecutionContext(ctx)
    expect(patchRes.status).toBe(200)
    expect(bodies).toHaveLength(1)
    const payload = JSON.parse(bodies[0]) as { text: string }
    expect(payload.text).toContain('https://thefastestsector.com/formula-1/slack-review-copy')
    const row = await slackRow(created.id)
    expect(row?.status).toBe('published')
    expect(row?.slack_notified_at).not.toBeNull()
  })
})
