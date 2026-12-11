import { SELF, createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Env } from '../env'
import worker from '../index'
import { extractSessionCookie, seedAdminUser } from './setup'

afterEach(() => {
  vi.restoreAllMocks()
})

function workerEnv(overrides: Partial<Env> = {}): Env {
  return { ...(env as unknown as Env), ...overrides }
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.toString()
  return input.url
}

async function insertNewsletter(row: {
  id: string
  subject: string
  preview: string
  content: string
  status: 'draft' | 'sent'
  sentAt: number | null
  recipientCount?: number
}) {
  const now = Date.now()
  await env.DB.prepare(
    `INSERT INTO newsletters
     (id, subject, preview_text, content, edition, status, recipient_count, created_at, updated_at, sent_at, created_by)
     VALUES (?, ?, ?, ?, 'all', ?, ?, ?, ?, ?, 'admin-test-1')`,
  )
    .bind(
      row.id,
      row.subject,
      row.preview,
      row.content,
      row.status,
      row.recipientCount ?? 0,
      now,
      now,
      row.sentAt,
    )
    .run()
}

async function loginCookie(): Promise<string> {
  const admin = await seedAdminUser()
  const loginRes = await SELF.fetch('https://thefastestsector.com/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: admin.email, password: admin.password }),
  })
  return extractSessionCookie(loginRes.headers.get('Set-Cookie'))
}

function installResendSpy(status = 200) {
  const bodies: string[] = []
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = requestUrl(input)
    if (url.startsWith('https://api.resend.com/')) {
      bodies.push(typeof init?.body === 'string' ? init.body : '')
      return new Response(status === 200 ? JSON.stringify({ id: 'email_123' }) : JSON.stringify({ message: 'nope' }), {
        status,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    return new Response('blocked', { status: 503 })
  })
  return { spy, bodies }
}

async function postSend(
  origin: string,
  cookie: string | null,
  payload: Record<string, unknown>,
  envOverrides: Partial<Env> = {},
) {
  const ctx = createExecutionContext()
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (cookie) headers.Cookie = cookie
  const response = await worker.fetch(
    new Request(`${origin}/api/newsletter/send`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    }),
    workerEnv({ RESEND_API_KEY: 're_test', ...envOverrides }),
    ctx,
  )
  await waitOnExecutionContext(ctx)
  return response
}

describe('Sector Sweep view in browser', () => {
  it('serves a sent issue as HTML and hides drafts', async () => {
    await insertNewsletter({
      id: 'sent-issue-1',
      subject: 'Sector Sweep — Monaco',
      preview: 'The streets',
      content: '<p>Paddock notes</p><img src="/media/images/car.png" alt="Car" />',
      status: 'sent',
      sentAt: Date.now(),
    })
    await insertNewsletter({
      id: 'draft-issue-1',
      subject: 'Still drafting',
      preview: '',
      content: '<p>Not ready</p>',
      status: 'draft',
      sentAt: null,
    })

    const sent = await SELF.fetch('https://thefastestsector.com/sector-sweep/issues/sent-issue-1')
    expect(sent.status).toBe(200)
    expect(sent.headers.get('Content-Type')).toContain('text/html')
    expect(sent.headers.get('Cache-Control')).toBe('no-store')
    expect(sent.headers.get('X-Robots-Tag')).toBe('noindex')
    const html = await sent.text()
    expect(html).toContain('Sector Sweep — Monaco')
    expect(html).toContain('Paddock notes')
    expect(html).toContain('src="https://thefastestsector.com/media/images/car.png"')
    expect(html).not.toContain('View in browser')
    expect(html).not.toContain('unsubscribe?e=')
    expect(html).toContain('href="/" target="_self"')
    expect(html).toContain('&larr; Back to The Fastest Sector</a>')

    const fromSweep = await SELF.fetch(
      'https://thefastestsector.com/sector-sweep/issues/sent-issue-1?from=sector-sweep',
    )
    expect(await fromSweep.text()).toContain('href="/sector-sweep" target="_self"')

    const fromAdminList = await SELF.fetch(
      'https://thefastestsector.com/sector-sweep/issues/sent-issue-1?from=admin-list',
    )
    const adminListHtml = await fromAdminList.text()
    expect(adminListHtml).toContain('href="/admin/newsletter" target="_self"')
    expect(adminListHtml).toContain('&larr; Back to Newsletters</a>')

    const fromAdminEdit = await SELF.fetch(
      'https://thefastestsector.com/sector-sweep/issues/sent-issue-1?from=admin-edit',
    )
    const adminEditHtml = await fromAdminEdit.text()
    expect(adminEditHtml).toContain('href="/admin/newsletter/edit/sent-issue-1" target="_self"')
    expect(adminEditHtml).toContain('&larr; Back to Newsletter Editor</a>')

    const fromUntrusted = await SELF.fetch(
      'https://thefastestsector.com/sector-sweep/issues/sent-issue-1?from=https://evil.example',
    )
    expect(await fromUntrusted.text()).toContain('href="/" target="_self"')

    const head = await SELF.fetch('https://thefastestsector.com/sector-sweep/issues/sent-issue-1', {
      method: 'HEAD',
    })
    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')

    const draft = await SELF.fetch('https://thefastestsector.com/sector-sweep/issues/draft-issue-1')
    expect(draft.status).toBe(404)
    const missing = await SELF.fetch('https://thefastestsector.com/sector-sweep/issues/missing-issue')
    expect(missing.status).toBe(404)
  })

  it('keeps a sent issue sent when a draft save clears status and sentAt', async () => {
    const sentAt = Date.now() - 50_000
    await insertNewsletter({
      id: 'keep-sent-1',
      subject: 'Already sent',
      preview: 'Out',
      content: '<p>Original</p>',
      status: 'sent',
      sentAt,
      recipientCount: 12,
    })
    const cookie = await loginCookie()
    const patch = await SELF.fetch('https://thefastestsector.com/api/newsletters/keep-sent-1', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        subject: 'Already sent — corrected',
        content: '<p>Corrected</p>',
        status: 'draft',
        sentAt: null,
        recipientCount: 0,
      }),
    })
    expect(patch.status).toBe(200)

    const row = await env.DB.prepare(
      'SELECT status, sent_at, recipient_count, subject, content FROM newsletters WHERE id = ?',
    )
      .bind('keep-sent-1')
      .first<{
        status: string
        sent_at: number | null
        recipient_count: number
        subject: string
        content: string
      }>()
    expect(row?.status).toBe('sent')
    expect(row?.sent_at).toBe(sentAt)
    expect(row?.recipient_count).toBe(12)
    expect(row?.subject).toBe('Already sent — corrected')
    expect(row?.content).toBe('<p>Corrected</p>')
  })

  it('marks the issue sent and puts the production view link in the email', async () => {
    await insertNewsletter({
      id: 'send-issue-1',
      subject: 'Draft subject',
      preview: '',
      content: '<p>Old</p>',
      status: 'draft',
      sentAt: null,
    })
    const cookie = await loginCookie()
    const { bodies } = installResendSpy()
    const res = await postSend('https://thefastestsector.com', cookie, {
      subject: 'Sector Sweep — Race week',
      html: '<p>Lights out</p>',
      previewText: 'This weekend',
      emails: ['reader@example.com'],
      newsletterId: 'send-issue-1',
      markSent: true,
    })
    expect(res.status).toBe(200)
    const payload = JSON.parse(bodies[0] || '{}') as { html?: string }
    expect(payload.html).toContain(
      'https://thefastestsector.com/sector-sweep/issues/send-issue-1',
    )
    expect(payload.html).toContain('>View in browser</a>')
    expect(payload.html?.indexOf('View in browser')).toBeLessThan(payload.html?.indexOf('<img') ?? -1)

    const row = await env.DB.prepare(
      'SELECT status, sent_at, recipient_count, subject, content FROM newsletters WHERE id = ?',
    )
      .bind('send-issue-1')
      .first<{
        status: string
        sent_at: number | null
        recipient_count: number
        subject: string
        content: string
      }>()
    expect(row?.status).toBe('sent')
    expect(row?.sent_at).toBeTypeOf('number')
    expect(row?.recipient_count).toBe(1)
    expect(row?.subject).toBe('Sector Sweep — Race week')
    expect(row?.content).toBe('<p>Lights out</p>')
  })

  it('points staging sends at the staging host', async () => {
    await insertNewsletter({
      id: 'staging-issue-1',
      subject: 'Staging draft',
      preview: '',
      content: '<p>Old</p>',
      status: 'draft',
      sentAt: null,
    })
    const { bodies } = installResendSpy()
    const res = await postSend(
      'https://staging.thefastestsector.com',
      null,
      {
        subject: 'Sector Sweep — Staging',
        html: '<p>Staging body</p>',
        previewText: '',
        emails: ['reader@example.com'],
        newsletterId: 'staging-issue-1',
        markSent: true,
      },
      { APP_ENV: 'staging' },
    )
    expect(res.status).toBe(200)
    const payload = JSON.parse(bodies[0] || '{}') as { html?: string }
    expect(payload.html).toContain(
      'https://staging.thefastestsector.com/sector-sweep/issues/staging-issue-1',
    )
    expect(payload.html).toContain('https://staging.thefastestsector.com/unsubscribe?')
  })

  it('returns the issue to draft when sending fails', async () => {
    await insertNewsletter({
      id: 'fail-issue-1',
      subject: 'Will fail',
      preview: '',
      content: '<p>Old</p>',
      status: 'draft',
      sentAt: null,
    })
    const cookie = await loginCookie()
    installResendSpy(500)
    const res = await postSend('https://thefastestsector.com', cookie, {
      subject: 'Sector Sweep — Failed',
      html: '<p>Nope</p>',
      previewText: '',
      emails: ['reader@example.com'],
      newsletterId: 'fail-issue-1',
      markSent: true,
    })
    expect(res.status).toBe(502)
    const row = await env.DB.prepare('SELECT status, sent_at FROM newsletters WHERE id = ?')
      .bind('fail-issue-1')
      .first<{ status: string; sent_at: number | null }>()
    expect(row?.status).toBe('draft')
    expect(row?.sent_at).toBeNull()

    const hidden = await SELF.fetch('https://thefastestsector.com/sector-sweep/issues/fail-issue-1')
    expect(hidden.status).toBe(404)
  })

  it('lists only sent Sector Sweep issues publicly in reverse chronological order', async () => {
    await env.DB.prepare('DELETE FROM newsletters').run()
    const older = Date.now() - 120_000
    const newer = Date.now() - 30_000
    await insertNewsletter({
      id: 'issue-old',
      subject: 'Sector Sweep — Issue 01',
      preview: 'First edition',
      content: '<p>Old body</p>',
      status: 'sent',
      sentAt: older,
      recipientCount: 40,
    })
    await insertNewsletter({
      id: 'issue-new',
      subject: 'Sector Sweep — Issue 02',
      preview: 'Second edition',
      content: '<p>New body</p>',
      status: 'sent',
      sentAt: newer,
      recipientCount: 55,
    })
    await insertNewsletter({
      id: 'issue-draft',
      subject: 'Sector Sweep — Draft 03',
      preview: 'Not sent',
      content: '<p>Draft body</p>',
      status: 'draft',
      sentAt: null,
    })

    const res = await SELF.fetch('https://thefastestsector.com/api/sector-sweep/issues')
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=60')
    const data = (await res.json()) as { issues: Array<Record<string, unknown>> }
    expect(data.issues.map((i) => i.id)).toEqual(['issue-new', 'issue-old'])
    expect(data.issues[0]).toEqual({
      id: 'issue-new',
      subject: 'Sector Sweep — Issue 02',
      previewText: 'Second edition',
      sentAt: newer,
      url: '/sector-sweep/issues/issue-new',
    })
    expect(data.issues[0]).not.toHaveProperty('content')
    expect(data.issues[0]).not.toHaveProperty('recipientCount')
  })

  it('rejects an unknown newsletter id before sending', async () => {
    const cookie = await loginCookie()
    const { spy } = installResendSpy()
    const res = await postSend('https://thefastestsector.com', cookie, {
      subject: 'Missing',
      html: '<p>Body</p>',
      emails: ['reader@example.com'],
      newsletterId: 'does-not-exist',
      markSent: true,
    })
    expect(res.status).toBe(404)
    expect(spy).not.toHaveBeenCalled()
  })
})
