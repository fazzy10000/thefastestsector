import type { Env } from './env'
import { CANONICAL_ORIGIN, articlePublicPath } from './routing'

const CLAIM_MS = 120_000
const RETRY_WINDOW_MS = 24 * 60 * 60 * 1000
const EXCERPT_MAX = 200

export type SlackArticle = {
  id: string
  title: string
  slug: string
  category: string
  excerpt: string
  author: string
}

/** Production only, and only when the webhook secret is set. */
export function slackEnabled(env: Env): boolean {
  if (!env.SLACK_ARTICLE_WEBHOOK_URL) return false
  if (env.APP_ENV === 'staging' || env.APP_ENV === 'preview') return false
  return true
}

let slackColumnsReady = false
const inFlight = new Set<string>()

export async function ensureSlackColumns(env: Env): Promise<void> {
  if (slackColumnsReady) return
  const statements = [
    `ALTER TABLE articles ADD COLUMN slack_pending INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE articles ADD COLUMN slack_claimed_at INTEGER`,
    `ALTER TABLE articles ADD COLUMN slack_notified_at INTEGER`,
  ]
  for (const sql of statements) {
    try {
      await env.DB.prepare(sql).run()
    } catch {
      // column already exists
    }
  }
  slackColumnsReady = true
}

function escapeSlack(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\|/g, '-')
}

function plainExcerpt(excerpt: string): string {
  const text = excerpt
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length <= EXCERPT_MAX) return text
  return `${text.slice(0, EXCERPT_MAX - 1).trimEnd()}…`
}

export function slackMessage(article: SlackArticle): { text: string } {
  const url = `${CANONICAL_ORIGIN}${articlePublicPath(article.category, article.slug)}`
  const lines = [`New on The Fastest Sector: <${url}|${escapeSlack(article.title)}>`]
  const excerpt = plainExcerpt(article.excerpt)
  if (excerpt) lines.push(escapeSlack(excerpt))
  const author = article.author.trim()
  if (author) lines.push(`By ${escapeSlack(author)}`)
  return { text: lines.join('\n') }
}

/**
 * Post pending articles. Pass ids to announce those rows only.
 * Omit ids to retry rows flagged in the last 24 hours.
 */
export async function announcePending(env: Env, ids?: string[]): Promise<void> {
  if (!slackEnabled(env)) return
  if (ids && ids.length === 0) return
  try {
    await ensureSlackColumns(env)
    const now = Date.now()
    let candidateIds: string[]
    if (ids) {
      const unique = [...new Set(ids)].slice(0, 20)
      const placeholders = unique.map(() => '?').join(', ')
      const { results } = await env.DB.prepare(
        `SELECT id FROM articles
         WHERE id IN (${placeholders})
           AND slack_pending = 1 AND status = 'published' AND slack_notified_at IS NULL`,
      )
        .bind(...unique)
        .all<{ id: string }>()
      candidateIds = (results || []).map((row) => row.id)
    } else {
      const { results } = await env.DB.prepare(
        `SELECT id FROM articles
         WHERE slack_pending = 1 AND status = 'published' AND slack_notified_at IS NULL
           AND published_at >= ?
         ORDER BY published_at ASC
         LIMIT 10`,
      )
        .bind(now - RETRY_WINDOW_MS)
        .all<{ id: string }>()
      candidateIds = (results || []).map((row) => row.id)
    }
    for (const id of candidateIds) {
      await announceOne(env, id, now)
    }
  } catch {
    console.error('slack announce failed')
  }
}

async function announceOne(env: Env, id: string, now: number): Promise<void> {
  const webhook = env.SLACK_ARTICLE_WEBHOOK_URL
  if (!webhook) return
  if (inFlight.has(id)) return
  inFlight.add(id)
  let claimedId = ''
  try {
    const claim = await env.DB.prepare(
      `UPDATE articles SET slack_claimed_at = ?
       WHERE id = ? AND slack_pending = 1 AND status = 'published' AND slack_notified_at IS NULL
         AND (slack_claimed_at IS NULL OR slack_claimed_at < ?)
       RETURNING id, title, slug, category, excerpt, author`,
    )
      .bind(now, id, now - CLAIM_MS)
      .all<SlackArticle>()
    const claimed = claim.results?.[0]
    if (!claimed || claim.meta.changes !== 1) return
    claimedId = claimed.id
    const res = await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...slackMessage(claimed),
        unfurl_links: true,
        unfurl_media: true,
      }),
      signal: AbortSignal.timeout(5000),
    })
    if (!res.ok) {
      console.error('slack announce failed', res.status)
      await releaseClaim(env, claimedId)
      return
    }
    await env.DB.prepare(
      `UPDATE articles SET slack_pending = 0, slack_notified_at = ?, slack_claimed_at = NULL WHERE id = ?`,
    )
      .bind(Date.now(), claimedId)
      .run()
  } catch {
    console.error('slack announce failed')
    if (claimedId) {
      await releaseClaim(env, claimedId).catch(() => {})
    }
  } finally {
    inFlight.delete(id)
  }
}

async function releaseClaim(env: Env, id: string): Promise<void> {
  await env.DB.prepare(
    `UPDATE articles SET slack_claimed_at = NULL WHERE id = ? AND slack_notified_at IS NULL`,
  )
    .bind(id)
    .run()
}
