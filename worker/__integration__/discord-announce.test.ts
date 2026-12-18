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
import { discordPayload, discordWebhookUrl } from '../discordAnnounce'
import { extractSessionCookie, seedAdminUser } from './setup'

const FAKE_DISCORD = 'https://discord.com/api/webhooks/123/fake-token'
const FAKE_SLACK = 'https://hooks.example.test/services/fake'

afterEach(() => {
  vi.restoreAllMocks()
})

function workerEnv(overrides: Partial<Env> = {}): Env {
  return { ...(env as unknown as Env), ...overrides }
}

function withDiscord(overrides: Partial<Env> = {}): Env {
  return workerEnv({ DISCORD_ARTICLE_WEBHOOK_URL: FAKE_DISCORD, ...overrides })
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.toString()
  return input.url
}

function installFetchSpy(options: { discordStatus?: number; slackStatus?: number } = {}) {
  const discordBodies: string[] = []
  const slackBodies: string[] = []
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = requestUrl(input)
    const body = typeof init?.body === 'string' ? init.body : ''
    if (url.startsWith(FAKE_DISCORD)) {
      discordBodies.push(body)
      return new Response(null, { status: options.discordStatus ?? 204 })
    }
    if (url.startsWith(FAKE_SLACK)) {
      slackBodies.push(body)
      return new Response('ok', { status: options.slackStatus ?? 200 })
    }
    return new Response('blocked', { status: 503 })
  })
  return { spy, discordBodies, slackBodies }
}

async function insertArticle(row: {
  id: string
  title: string
  slug: string
  excerpt: string
  author?: string
  featuredImage?: string
  status: string
  scheduledAt?: number | null
  publishedAt?: number | null
}) {
  const now = Date.now()
  await env.DB.prepare(
    `INSERT INTO articles
     (id, title, slug, excerpt, content, featured_image, category, content_type, author, status, scheduled_at, created_at, updated_at, published_at)
     VALUES (?, ?, ?, ?, '<p>Body</p>', ?, 'formula-1', 'news', ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      row.id,
      row.title,
      row.slug,
      row.excerpt,
      row.featuredImage ?? '',
      row.author ?? 'Ada',
      row.status,
      row.scheduledAt ?? null,
      now,
      now,
      row.publishedAt ?? null,
    )
    .run()
}

async function discordRow(id: string) {
  return env.DB.prepare(
    `SELECT status, discord_pending, discord_notified_at, discord_claimed_at, slack_pending, slack_notified_at
     FROM articles WHERE id = ?`,
  )
    .bind(id)
    .first<{
      status: string
      discord_pending: number
      discord_notified_at: number | null
      discord_claimed_at: number | null
      slack_pending: number
      slack_notified_at: number | null
    }>()
}

async function runCron(target: Env) {
  const ctx = createExecutionContext()
  await worker.scheduled(createScheduledController({ cron: '*/5 * * * *', scheduledTime: Date.now() }), target, ctx)
  await waitOnExecutionContext(ctx)
}

describe('Discord announce helpers', () => {
  it('accepts only Discord webhook URLs', () => {
    expect(discordWebhookUrl(FAKE_DISCORD)).toBe(FAKE_DISCORD)
    expect(discordWebhookUrl('https://discordapp.com/api/webhooks/1/token')).toContain('discordapp.com')
    expect(discordWebhookUrl('https://hooks.example.test/services/fake')).toBeNull()
    expect(discordWebhookUrl('http://discord.com/api/webhooks/1/token')).toBeNull()
  })

  it('builds an embed and neutralises mentions', () => {
    const payload = discordPayload({
      id: '1',
      title: 'Podium *and* @everyone',
      slug: 'discord-embed-story',
      category: 'formula-1',
      excerpt: 'Hello <b>grid</b> & points',
      author: 'Ada',
      featured_image: '/media/images/monza.jpg',
    })
    expect(payload.content).toBe('New on The Fastest Sector')
    expect(payload.allowed_mentions).toEqual({ parse: [] })
    expect(payload.embeds).toHaveLength(1)
    expect(payload.embeds[0].url).toBe('https://thefastestsector.com/formula-1/discord-embed-story')
    expect(payload.embeds[0].title).toContain('Podium \\*and\\*')
    expect(payload.embeds[0].title).toContain('@\u200beveryone')
    expect(payload.embeds[0].description).toBe('Hello grid & points')
    expect(payload.embeds[0].image?.url).toBe('https://thefastestsector.com/media/images/monza.jpg')
    expect(payload.embeds[0].footer?.text).toBe('By Ada · Formula 1')
    expect(payload.embeds[0].color).toBe(0xc8102e)
  })
})

describe('Discord announce on publish', () => {
  it('posts a due scheduled article once with an embed', async () => {
    const now = Date.now()
    await insertArticle({
      id: 'discord-due-1',
      title: 'Podium & Points',
      slug: 'discord-podium-points',
      excerpt: 'Hello <b>grid</b> & points',
      author: 'Ada',
      featuredImage: '/media/images/monza.jpg',
      status: 'scheduled',
      scheduledAt: now - 5_000,
    })
    await insertArticle({
      id: 'discord-future-1',
      title: 'Still embargoed',
      slug: 'discord-still-embargoed',
      excerpt: 'Not yet.',
      status: 'scheduled',
      scheduledAt: now + 86_400_000,
    })

    const { discordBodies } = installFetchSpy()
    await runCron(withDiscord())

    expect(discordBodies).toHaveLength(1)
    const payload = JSON.parse(discordBodies[0]) as {
      content: string
      allowed_mentions: { parse: string[] }
      embeds: Array<{ title: string; url: string; description?: string; image?: { url: string }; footer?: { text: string } }>
    }
    expect(payload.content).toBe('New on The Fastest Sector')
    expect(payload.allowed_mentions).toEqual({ parse: [] })
    expect(payload.embeds[0].url).toBe('https://thefastestsector.com/formula-1/discord-podium-points')
    expect(payload.embeds[0].title).toBe('Podium & Points')
    expect(payload.embeds[0].description).toBe('Hello grid & points')
    expect(payload.embeds[0].image?.url).toBe('https://thefastestsector.com/media/images/monza.jpg')
    expect(payload.embeds[0].footer?.text).toBe('By Ada · Formula 1')

    const posted = await discordRow('discord-due-1')
    expect(posted?.status).toBe('published')
    expect(posted?.discord_pending).toBe(0)
    expect(posted?.discord_notified_at).not.toBeNull()

    const future = await discordRow('discord-future-1')
    expect(future?.status).toBe('scheduled')
    expect(future?.discord_pending).toBe(0)

    await runCron(withDiscord())
    expect(discordBodies).toHaveLength(1)
  })

  it('does not post articles that were already published', async () => {
    await insertArticle({
      id: 'discord-already-live',
      title: 'Already live',
      slug: 'discord-already-live',
      excerpt: 'Old story.',
      status: 'published',
      publishedAt: Date.now(),
    })
    const { discordBodies } = installFetchSpy()
    await runCron(withDiscord())
    expect(discordBodies).toHaveLength(0)
    const row = await discordRow('discord-already-live')
    expect(row?.discord_pending).toBe(0)
    expect(row?.discord_notified_at).toBeNull()
  })

  it('publishes without posting when the webhook secret is missing', async () => {
    await insertArticle({
      id: 'discord-no-secret',
      title: 'No secret',
      slug: 'discord-no-secret',
      excerpt: 'Quiet.',
      status: 'scheduled',
      scheduledAt: Date.now() - 1_000,
    })
    const { discordBodies } = installFetchSpy()
    await runCron(workerEnv())
    expect(discordBodies).toHaveLength(0)
    const row = await discordRow('discord-no-secret')
    expect(row?.status).toBe('published')
    expect(row?.discord_pending).toBe(0)
    expect(row?.discord_notified_at).toBeNull()
  })

  it('does not post from staging even when a webhook is set', async () => {
    await insertArticle({
      id: 'discord-staging',
      title: 'Staging story',
      slug: 'discord-staging-story',
      excerpt: 'Stay quiet.',
      status: 'scheduled',
      scheduledAt: Date.now() - 1_000,
    })
    const { discordBodies } = installFetchSpy()
    await runCron(withDiscord({ APP_ENV: 'staging' }))
    expect(discordBodies).toHaveLength(0)
    const row = await discordRow('discord-staging')
    expect(row?.status).toBe('published')
    expect(row?.discord_pending).toBe(0)
  })

  it('does not fetch a non-Discord webhook URL', async () => {
    await insertArticle({
      id: 'discord-bad-host',
      title: 'Bad host',
      slug: 'discord-bad-host',
      excerpt: 'No fetch.',
      status: 'scheduled',
      scheduledAt: Date.now() - 1_000,
    })
    const { spy, discordBodies } = installFetchSpy()
    await runCron(workerEnv({ DISCORD_ARTICLE_WEBHOOK_URL: 'https://evil.example.test/api/webhooks/1/token' }))
    expect(discordBodies).toHaveLength(0)
    expect(spy.mock.calls.some((call) => requestUrl(call[0] as RequestInfo).includes('evil.example.test'))).toBe(false)
    const row = await discordRow('discord-bad-host')
    expect(row?.status).toBe('published')
    expect(row?.discord_pending).toBe(0)
  })

  it('keeps the article published when Discord fails, then retries once', async () => {
    await insertArticle({
      id: 'discord-retry',
      title: 'Retry me',
      slug: 'discord-retry-me',
      excerpt: 'Second try.',
      status: 'scheduled',
      scheduledAt: Date.now() - 1_000,
    })
    const first = installFetchSpy({ discordStatus: 500 })
    await runCron(withDiscord())
    expect(first.discordBodies).toHaveLength(1)
    const failed = await discordRow('discord-retry')
    expect(failed?.status).toBe('published')
    expect(failed?.discord_pending).toBe(1)
    expect(failed?.discord_notified_at).toBeNull()
    expect(failed?.discord_claimed_at).toBeNull()

    vi.restoreAllMocks()
    const second = installFetchSpy({ discordStatus: 204 })
    await runCron(withDiscord())
    expect(second.discordBodies).toHaveLength(1)
    const posted = await discordRow('discord-retry')
    expect(posted?.discord_pending).toBe(0)
    expect(posted?.discord_notified_at).not.toBeNull()
  })

  it('posts once when two cron runs overlap', async () => {
    await insertArticle({
      id: 'discord-overlap',
      title: 'Overlap',
      slug: 'discord-overlap',
      excerpt: 'One message.',
      status: 'scheduled',
      scheduledAt: Date.now() - 1_000,
    })
    const bodies: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = requestUrl(input)
      if (url.startsWith(FAKE_DISCORD)) {
        bodies.push(typeof init?.body === 'string' ? init.body : '')
        await new Promise((resolve) => setTimeout(resolve, 50))
        return new Response(null, { status: 204 })
      }
      return new Response('blocked', { status: 503 })
    })
    const target = withDiscord()
    const ctxA = createExecutionContext()
    const ctxB = createExecutionContext()
    await Promise.all([
      worker.scheduled(createScheduledController({ cron: '*/5 * * * *', scheduledTime: Date.now() }), target, ctxA),
      worker.scheduled(createScheduledController({ cron: '*/5 * * * *', scheduledTime: Date.now() }), target, ctxB),
    ])
    await Promise.all([waitOnExecutionContext(ctxA), waitOnExecutionContext(ctxB)])
    expect(bodies).toHaveLength(1)
    const row = await discordRow('discord-overlap')
    expect(row?.status).toBe('published')
    expect(row?.discord_notified_at).not.toBeNull()
  })

  it('posts when an editor publishes now, and not when they edit or save a draft', async () => {
    const admin = await seedAdminUser({ id: 'discord-admin', email: 'discord-admin@tfs.local' })
    const loginRes = await SELF.fetch('https://thefastestsector.com/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: admin.email, password: admin.password }),
    })
    const cookie = extractSessionCookie(loginRes.headers.get('Set-Cookie'))

    const { discordBodies } = installFetchSpy()
    const draftCtx = createExecutionContext()
    const draftRes = await worker.fetch(
      new Request('https://thefastestsector.com/api/articles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          title: 'Draft only',
          slug: 'discord-draft-only',
          excerpt: 'Not live.',
          content: '<p>Draft</p>',
          category: 'formula-1',
          author: 'Ada',
          status: 'draft',
        }),
      }),
      withDiscord(),
      draftCtx,
    )
    await waitOnExecutionContext(draftCtx)
    expect(draftRes.status).toBe(200)
    expect(discordBodies).toHaveLength(0)

    const publishCtx = createExecutionContext()
    const publishRes = await worker.fetch(
      new Request('https://thefastestsector.com/api/articles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          title: 'Live now',
          slug: 'discord-live-now',
          excerpt: 'On the site.',
          content: '<p>Live</p>',
          category: 'formula-1',
          author: 'Ada',
          status: 'published',
        }),
      }),
      withDiscord(),
      publishCtx,
    )
    await waitOnExecutionContext(publishCtx)
    expect(publishRes.status).toBe(200)
    const created = (await publishRes.json()) as { id: string }
    expect(discordBodies).toHaveLength(1)
    const payload = JSON.parse(discordBodies[0]) as { embeds: Array<{ url: string; title: string }> }
    expect(payload.embeds[0].url).toContain('https://thefastestsector.com/formula-1/discord-live-now')
    expect(payload.embeds[0].title).toBe('Live now')

    const editCtx = createExecutionContext()
    const editRes = await worker.fetch(
      new Request(`https://thefastestsector.com/api/articles/${created.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ title: 'Live now, edited' }),
      }),
      withDiscord(),
      editCtx,
    )
    await waitOnExecutionContext(editCtx)
    expect(editRes.status).toBe(200)
    expect(discordBodies).toHaveLength(1)

    const scheduledCtx = createExecutionContext()
    const scheduledRes = await worker.fetch(
      new Request('https://thefastestsector.com/api/articles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          title: 'Later',
          slug: 'discord-later',
          excerpt: 'Wait.',
          content: '<p>Later</p>',
          category: 'formula-1',
          author: 'Ada',
          status: 'scheduled',
          scheduledAt: Date.now() + 86_400_000,
        }),
      }),
      withDiscord(),
      scheduledCtx,
    )
    await waitOnExecutionContext(scheduledCtx)
    expect(scheduledRes.status).toBe(200)
    expect(discordBodies).toHaveLength(1)
  })

  it('posts when a draft is published from the editor', async () => {
    const admin = await seedAdminUser({ id: 'discord-admin-2', email: 'discord-admin-2@tfs.local' })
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
        slug: 'discord-review-copy',
        excerpt: 'Ready.',
        content: '<p>Ready</p>',
        category: 'formula-1',
        author: 'Ada',
        status: 'draft',
      }),
    })
    expect(createRes.status).toBe(200)
    const created = (await createRes.json()) as { id: string }

    const { discordBodies } = installFetchSpy()
    const ctx = createExecutionContext()
    const patchRes = await worker.fetch(
      new Request(`https://thefastestsector.com/api/articles/${created.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ status: 'published' }),
      }),
      withDiscord(),
      ctx,
    )
    await waitOnExecutionContext(ctx)
    expect(patchRes.status).toBe(200)
    expect(discordBodies).toHaveLength(1)
    const payload = JSON.parse(discordBodies[0]) as { embeds: Array<{ url: string }> }
    expect(payload.embeds[0].url).toContain('https://thefastestsector.com/formula-1/discord-review-copy')
    const row = await discordRow(created.id)
    expect(row?.status).toBe('published')
    expect(row?.discord_notified_at).not.toBeNull()
  })

  it('posts to Discord even when Slack fails, and the reverse', async () => {
    await insertArticle({
      id: 'discord-slack-split',
      title: 'Split channels',
      slug: 'discord-slack-split',
      excerpt: 'Independent.',
      status: 'scheduled',
      scheduledAt: Date.now() - 1_000,
    })
    const first = installFetchSpy({ discordStatus: 204, slackStatus: 500 })
    await runCron(withDiscord({ SLACK_ARTICLE_WEBHOOK_URL: FAKE_SLACK }))
    expect(first.discordBodies).toHaveLength(1)
    expect(first.slackBodies).toHaveLength(1)
    const split = await discordRow('discord-slack-split')
    expect(split?.status).toBe('published')
    expect(split?.discord_pending).toBe(0)
    expect(split?.discord_notified_at).not.toBeNull()
    expect(split?.slack_pending).toBe(1)
    expect(split?.slack_notified_at).toBeNull()

    vi.restoreAllMocks()
    await insertArticle({
      id: 'discord-fail-slack-ok',
      title: 'Discord fails',
      slug: 'discord-fail-slack-ok',
      excerpt: 'Slack still posts.',
      status: 'scheduled',
      scheduledAt: Date.now() - 1_000,
    })
    const second = installFetchSpy({ discordStatus: 500, slackStatus: 200 })
    await runCron(withDiscord({ SLACK_ARTICLE_WEBHOOK_URL: FAKE_SLACK }))
    expect(second.discordBodies).toHaveLength(1)
    expect(second.slackBodies).toHaveLength(1)
    const reverse = await discordRow('discord-fail-slack-ok')
    expect(reverse?.discord_pending).toBe(1)
    expect(reverse?.discord_notified_at).toBeNull()
    expect(reverse?.slack_pending).toBe(0)
    expect(reverse?.slack_notified_at).not.toBeNull()
  })
})
