import type { Env } from './env'
import { wordpressDisplayUrl } from '../src/lib/wordpressImage'
import { CANONICAL_ORIGIN, articlePublicPath } from './routing'

const CLAIM_MS = 120_000
const RETRY_WINDOW_MS = 24 * 60 * 60 * 1000
const EXCERPT_MAX = 200
const TITLE_MAX = 256
const EMBED_COLOR = 0xc8102e

const CATEGORY_LABELS: Record<string, string> = {
  news: 'News',
  'formula-1': 'Formula 1',
  'feeder-series': 'Feeder Series',
  'formula-e': 'Formula E',
  indycar: 'IndyCar',
  exclusive: 'Exclusive',
  'f1-academy': 'F1 Academy',
  other: 'Other',
}

export type DiscordArticle = {
  id: string
  title: string
  slug: string
  category: string
  excerpt: string
  author: string
  featured_image: string
}

export type DiscordEmbedPayload = {
  content: string
  allowed_mentions: { parse: string[] }
  embeds: Array<{
    title: string
    url: string
    description?: string
    color: number
    image?: { url: string }
    footer?: { text: string }
  }>
}

/** Production only, and only when a Discord webhook secret is set. */
export function discordEnabled(env: Env): boolean {
  if (!discordWebhookUrl(env.DISCORD_ARTICLE_WEBHOOK_URL)) return false
  if (env.APP_ENV === 'staging' || env.APP_ENV === 'preview') return false
  return true
}

export function discordWebhookUrl(raw: string | undefined): string | null {
  if (!raw) return null
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:') return null
    const host = url.hostname.toLowerCase()
    if (host !== 'discord.com' && host !== 'discordapp.com') return null
    if (!url.pathname.startsWith('/api/webhooks/')) return null
    return url.toString()
  } catch {
    return null
  }
}

let discordColumnsReady = false
const inFlight = new Set<string>()

export async function ensureDiscordColumns(env: Env): Promise<void> {
  if (discordColumnsReady) return
  const statements = [
    `ALTER TABLE articles ADD COLUMN discord_pending INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE articles ADD COLUMN discord_claimed_at INTEGER`,
    `ALTER TABLE articles ADD COLUMN discord_notified_at INTEGER`,
  ]
  for (const sql of statements) {
    try {
      await env.DB.prepare(sql).run()
    } catch {
      // column already exists
    }
  }
  discordColumnsReady = true
}

function escapeDiscord(value: string): string {
  return value.replace(/[\\*_~`|>]/g, '\\$&').replace(/@/g, '@\u200b')
}

function plainExcerpt(excerpt: string): string {
  const text = excerpt
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length <= EXCERPT_MAX) return text
  return `${text.slice(0, EXCERPT_MAX - 1).trimEnd()}…`
}

function clip(value: string, max: number): string {
  if (value.length <= max) return value
  return `${value.slice(0, max - 1).trimEnd()}…`
}

function publicImageUrl(src: string): string | null {
  const displayed = wordpressDisplayUrl(src)
  const value = displayed.trim()
  if (!value) return null
  if (value.startsWith('https://')) return value
  if (value.startsWith('http://')) return null
  return `${CANONICAL_ORIGIN}${value.startsWith('/') ? '' : '/'}${value}`
}

export function discordPayload(article: DiscordArticle): DiscordEmbedPayload {
  const url = `${CANONICAL_ORIGIN}${articlePublicPath(article.category, article.slug)}`
  const title = clip(article.title.trim() || 'Untitled', TITLE_MAX)
  const excerpt = plainExcerpt(article.excerpt)
  const author = article.author.trim()
  const category = CATEGORY_LABELS[article.category] || article.category
  const footerParts = [author ? `By ${author}` : '', category].filter(Boolean)
  const image = publicImageUrl(article.featured_image)
  const embed: DiscordEmbedPayload['embeds'][number] = {
    title: escapeDiscord(title),
    url,
    color: EMBED_COLOR,
  }
  if (excerpt) embed.description = escapeDiscord(excerpt)
  if (image) embed.image = { url: image }
  if (footerParts.length) embed.footer = { text: escapeDiscord(footerParts.join(' · ')) }
  return {
    content: 'New on The Fastest Sector',
    allowed_mentions: { parse: [] },
    embeds: [embed],
  }
}

/**
 * Post pending articles. Pass ids to announce those rows only.
 * Omit ids to retry rows flagged in the last 24 hours.
 */
export async function announceDiscordPending(env: Env, ids?: string[]): Promise<void> {
  if (!discordEnabled(env)) return
  if (ids && ids.length === 0) return
  try {
    await ensureDiscordColumns(env)
    const now = Date.now()
    let candidateIds: string[]
    if (ids) {
      const unique = [...new Set(ids)].slice(0, 20)
      const placeholders = unique.map(() => '?').join(', ')
      const { results } = await env.DB.prepare(
        `SELECT id FROM articles
         WHERE id IN (${placeholders})
           AND discord_pending = 1 AND status = 'published' AND discord_notified_at IS NULL`,
      )
        .bind(...unique)
        .all<{ id: string }>()
      candidateIds = (results || []).map((row) => row.id)
    } else {
      const { results } = await env.DB.prepare(
        `SELECT id FROM articles
         WHERE discord_pending = 1 AND status = 'published' AND discord_notified_at IS NULL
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
    console.error('discord announce failed')
  }
}

async function announceOne(env: Env, id: string, now: number): Promise<void> {
  const webhook = discordWebhookUrl(env.DISCORD_ARTICLE_WEBHOOK_URL)
  if (!webhook) return
  if (inFlight.has(id)) return
  inFlight.add(id)
  let claimedId = ''
  try {
    const claim = await env.DB.prepare(
      `UPDATE articles SET discord_claimed_at = ?
       WHERE id = ? AND discord_pending = 1 AND status = 'published' AND discord_notified_at IS NULL
         AND (discord_claimed_at IS NULL OR discord_claimed_at < ?)
       RETURNING id, title, slug, category, excerpt, author, featured_image`,
    )
      .bind(now, id, now - CLAIM_MS)
      .all<DiscordArticle>()
    const claimed = claim.results?.[0]
    if (!claimed || claim.meta.changes !== 1) return
    claimedId = claimed.id
    const res = await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(discordPayload(claimed)),
      signal: AbortSignal.timeout(5000),
    })
    if (!res.ok) {
      console.error('discord announce failed', res.status)
      await releaseClaim(env, claimedId)
      return
    }
    await env.DB.prepare(
      `UPDATE articles SET discord_pending = 0, discord_notified_at = ?, discord_claimed_at = NULL WHERE id = ?`,
    )
      .bind(Date.now(), claimedId)
      .run()
  } catch {
    console.error('discord announce failed')
    if (claimedId) {
      await releaseClaim(env, claimedId).catch(() => {})
    }
  } finally {
    inFlight.delete(id)
  }
}

async function releaseClaim(env: Env, id: string): Promise<void> {
  await env.DB.prepare(
    `UPDATE articles SET discord_claimed_at = NULL WHERE id = ? AND discord_notified_at IS NULL`,
  )
    .bind(id)
    .run()
}
