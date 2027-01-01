import type { Env, SessionUser, UserRole } from './env'
import {
  can,
  clearSessionCookie,
  createSessionToken,
  getSessionUser,
  hashPassword,
  isStagingEnv,
  requireUser,
  sessionCookie,
  verifyPassword,
} from './auth'
import { id, json, parseJson, parseJsonArray, parseJsonValue } from './http'
import { sendViaResend, sendTransactionalEmail } from '../src/lib/resendSend'
import { verifyUnsubscribeToken } from '../src/lib/unsubscribeToken'
import { CANONICAL_ORIGIN } from './routing'
import { newsletterIssueUrl } from './newsletterView'
import { DEFAULT_SEO_SETTINGS, DEFAULT_SETTINGS } from '../src/lib/types'
import { mergeSettings } from '../src/lib/mergeSettings'
import { normalizeCategory } from '../src/lib/normalizeCategory'
import { isArticleCategory } from '../src/lib/articlePath'
import { ensureScheduleTable, readScheduleSnapshot, syncSchedule } from './schedule/sync'
import { sortEventsChronologically, withStatus } from './schedule/status'
import { STANDINGS_SERIES, readStoredStandings } from './standings'
import type { StandingsSeries } from './standings/types'
import {
  ANALYTICS_TIME_ZONE,
  DATA_CENTER_ASNS,
  isKnownBotUserAgent,
  normalizeSource,
} from '../src/lib/analyticsRules'
import { sanitizeGamesContent } from '../src/data/gameContent'
import { handlePollApi } from './polls'
import { claimSlug, cleanStoredContent, SlugRejected } from './articleStore'
import { purgePublicTags } from './publicCache'
import { ARTICLE_ROW_BY_SLUG } from './articleSql'
import { cachedResolvePillar } from './pillarPages'
import { quizQuestionShapeError } from '../src/lib/quiz'
import { announcePending, ensureSlackColumns, slackEnabled } from './slackAnnounce'
import { announceDiscordPending, discordEnabled, ensureDiscordColumns } from './discordAnnounce'
import { AD_PLACEMENTS } from '../src/lib/contracts'
import type { AdPlacement } from '../src/lib/types'
import {
  getAdsConfig,
  isValidAdUnitId,
  isValidPublisherId,
  validateAdsConfigInput,
} from './adsense'

function validateQuizQuestions(value: unknown): string | null {
  if (!Array.isArray(value)) return 'Questions must be a list.'
  for (let i = 0; i < value.length; i++) {
    const error = quizQuestionShapeError(value[i], i)
    if (error) return error
  }
  return null
}

/** Extract article slug from public paths: /{category}/{slug} or legacy /article/{slug}. */
function articleSlugFromPath(pagePath: string): string {
  const legacy = pagePath.match(/^\/article\/([^/?#]+)/)
  if (legacy) {
    try {
      return decodeURIComponent(legacy[1])
    } catch {
      return legacy[1]
    }
  }
  const parts = pagePath.split('/').filter(Boolean)
  if (parts.length >= 2 && isArticleCategory(parts[0])) {
    try {
      return decodeURIComponent(parts[1])
    } catch {
      return parts[1]
    }
  }
  return ''
}

/** Old WordPress endpoints (oEmbed, feeds, tag archives, date archives) still requested by crawlers. */
const LEGACY_WP_PATH = /^\/(wp-|xmlrpc|feed(\/|$)|tag\/|\d{4}\/\d{2}\/)|\.php(\/|$)|\/feed\/?$/i

/**
 * SQL condition excluding legacy WordPress paths and article URLs that match no article,
 * so rows recorded before client-side 404 filtering don't count.
 */
function countableViewSql(alias = ''): string {
  const p = alias ? `${alias}.` : ''
  return `(${p}path NOT LIKE '/wp-%' AND ${p}path NOT LIKE '/xmlrpc%' AND ${p}path NOT LIKE '/tag/%'
    AND ${p}path NOT LIKE '/feed%' AND ${p}path NOT LIKE '%/feed' AND ${p}path NOT LIKE '%/feed/'
    AND ${p}path NOT LIKE '%.php%' AND ${p}path NOT GLOB '/[0-9][0-9][0-9][0-9]/[0-9][0-9]/*'
    AND (${p}article_slug = '' OR ${p}article_slug IN (SELECT slug FROM articles)))`
}
const COUNTABLE = countableViewSql()
const COUNTABLE_PV = countableViewSql('pv')

/** Rows recorded before the hour column existed fall back to their UTC hour. */
const HOUR_SQL = `COALESCE(hour, CAST(strftime('%H', created_at / 1000, 'unixepoch') AS INTEGER))`
const USERS_SQL = `COUNT(DISTINCT NULLIF(visitor_id, ''))`
const SESSIONS_SQL = `COUNT(DISTINCT NULLIF(session_id, ''))`

const reportingClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: ANALYTICS_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
})

/** Calendar day and hour in the reporting time zone, as GA reports them. */
function reportingDayHour(ts: number): { day: string; hour: number } {
  const parts = Object.fromEntries(reportingClock.formatToParts(ts).map((p) => [p.type, p.value]))
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) }
}

/** Approximates GA's bot exclusion: known bot user agents, headerless clients, data-centre networks. */
function isBotRequest(request: Request): boolean {
  if (isKnownBotUserAgent(request.headers.get('User-Agent') || '')) return true
  if (!request.headers.get('Accept-Language')) return true
  const asn = (request as Request & { cf?: { asn?: number } }).cf?.asn
  return typeof asn === 'number' && DATA_CENTER_ASNS.has(asn)
}

function deviceFromUserAgent(ua: string): string {
  if (/iPad|Tablet/i.test(ua)) return 'tablet'
  if (/Mobi|Android|iPhone/i.test(ua)) return 'mobile'
  if (!ua) return ''
  return 'desktop'
}

type ArticleRow = {
  id: string
  title: string
  slug: string
  excerpt: string
  content: string
  featured_image: string
  category: string
  content_type: string
  tags_json: string
  author: string
  author_id: string
  editor?: string
  editor_id?: string
  reviewed_by?: string
  reviewed_by_id?: string
  reviewed_at?: number | null
  status: string
  featured: number
  scheduled_at: number | null
  created_at: number
  updated_at: number
  published_at: number | null
}

function mapArticle(row: ArticleRow) {
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    excerpt: row.excerpt,
    content: rewriteMediaUrls(row.content),
    featuredImage: rewriteMediaUrls(row.featured_image),
    category: normalizeCategory(row.category, row.title, row.slug),
    contentType: row.content_type,
    tags: parseJsonArray(row.tags_json),
    author: row.author,
    authorId: row.author_id,
    editor: row.editor ?? '',
    editorId: row.editor_id ?? '',
    reviewedBy: row.reviewed_by ?? '',
    reviewedById: row.reviewed_by_id ?? '',
    reviewedAt: row.reviewed_at ?? null,
    status: row.status,
    featured: Boolean(row.featured),
    scheduledAt: row.scheduled_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at,
  }
}

/** Old uploads stored absolute r2.dev URLs; serve them via the Worker instead. */
function rewriteMediaUrls(value: string): string {
  if (!value) return value
  return value
    .replace(/https:\/\/pub-[a-z0-9]+\.r2\.dev\/((?:images|videos)\/[^\s"'\\]+)/gi, '/media/$1')
    .replace(/https:\/\/[^/\s"']+\/media\/((?:images|videos)\/[^\s"'\\]+)/gi, '/media/$1')
}

function normalizeExternalUrl(raw: string): string {
  const value = (raw || '').trim()
  if (!value) return ''
  if (/^(https?:|mailto:|tel:)/i.test(value)) return value
  if (value.startsWith('//')) return `https:${value}`
  return `https://${value}`
}

async function purgeSitemapCache(env: Env): Promise<void> {
  await purgePublicTags(env, ['articles', 'sitemap'])
}

let editorColumnsReady = false

async function ensureArticleEditorColumns(env: Env) {
  if (editorColumnsReady) return
  try {
    await env.DB.prepare(`ALTER TABLE articles ADD COLUMN editor TEXT NOT NULL DEFAULT ''`).run()
  } catch {
    // column already exists
  }
  try {
    await env.DB.prepare(`ALTER TABLE articles ADD COLUMN editor_id TEXT NOT NULL DEFAULT ''`).run()
  } catch {
    // column already exists
  }
  try {
    await env.DB.prepare(`ALTER TABLE articles ADD COLUMN reviewed_by TEXT NOT NULL DEFAULT ''`).run()
  } catch {
    // column already exists
  }
  try {
    await env.DB.prepare(`ALTER TABLE articles ADD COLUMN reviewed_by_id TEXT NOT NULL DEFAULT ''`).run()
  } catch {
    // column already exists
  }
  try {
    await env.DB.prepare(`ALTER TABLE articles ADD COLUMN reviewed_at INTEGER`).run()
  } catch {
    // column already exists
  }
  await env.DB.prepare(
    `CREATE INDEX IF NOT EXISTS idx_articles_status_published_at ON articles(status, published_at DESC)`,
  ).run()
  editorColumnsReady = true
}

let passwordResetsReady = false

async function ensurePasswordResetsTable(env: Env) {
  if (passwordResetsReady) return
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS password_resets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      email TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_password_resets_email ON password_resets(email)`),
  ])
  passwordResetsReady = true
}

function passwordResetEmailHtml(resetUrl: string): string {
  const safeUrl = resetUrl
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
  return `<!DOCTYPE html>
<html>
<body style="margin:0;padding:0;background:#0b0b0c;font-family:Inter,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0b0b0c;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width:480px;background:#161618;border-radius:12px;padding:32px;border:1px solid #2a2a2e;">
          <tr>
            <td>
              <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#c8102e;font-weight:700;">The Fastest Sector</p>
              <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#ffffff;">Reset your password</h1>
              <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#b3b3b8;">
                We received a request to reset your admin password. Click the button below to choose a new one. This link expires in 1 hour.
              </p>
              <p style="margin:0 0 28px;">
                <a href="${safeUrl}" style="display:inline-block;background:#c8102e;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 20px;border-radius:8px;">
                  Reset password
                </a>
              </p>
              <p style="margin:0;font-size:12px;line-height:1.5;color:#7a7a80;">
                If you did not request this, you can ignore this email. Your password will stay the same.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

let statsAdsTablesReady = false

async function ensureStatsAdsTables(env: Env) {
  if (statsAdsTablesReady) return
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS page_views (
      id TEXT PRIMARY KEY,
      path TEXT NOT NULL,
      article_slug TEXT NOT NULL DEFAULT '',
      referrer TEXT NOT NULL DEFAULT '',
      visitor_id TEXT NOT NULL DEFAULT '',
      session_id TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT '',
      country TEXT NOT NULL DEFAULT '',
      device TEXT NOT NULL DEFAULT '',
      day TEXT NOT NULL,
      hour INTEGER,
      created_at INTEGER NOT NULL
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_page_views_day ON page_views(day)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_page_views_created ON page_views(created_at)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_page_views_path ON page_views(path)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_page_views_slug ON page_views(article_slug)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS ads (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      placement TEXT NOT NULL DEFAULT 'article-sidebar',
      image_url TEXT NOT NULL DEFAULT '',
      target_url TEXT NOT NULL DEFAULT '',
      html TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      starts_at INTEGER,
      ends_at INTEGER,
      impressions INTEGER NOT NULL DEFAULT 0,
      clicks INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ads_placement ON ads(placement, active)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS newsletter_templates (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT '',
      preview_text TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      created_by TEXT NOT NULL DEFAULT ''
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS article_likes (
      id TEXT PRIMARY KEY,
      article_id TEXT NOT NULL,
      visitor_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE(article_id, visitor_id)
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_article_likes_article ON article_likes(article_id)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS article_comments (
      id TEXT PRIMARY KEY,
      article_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      author_email TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      visitor_id TEXT NOT NULL DEFAULT '',
      parent_id TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      reviewed_at INTEGER,
      reviewed_by TEXT NOT NULL DEFAULT ''
    )`),
    env.DB.prepare(
      `CREATE INDEX IF NOT EXISTS idx_article_comments_article ON article_comments(article_id, status, created_at)`,
    ),
    env.DB.prepare(
      `CREATE INDEX IF NOT EXISTS idx_article_comments_status ON article_comments(status, created_at)`,
    ),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS article_shares (
      id TEXT PRIMARY KEY,
      article_id TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT '',
      visitor_id TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_article_shares_article ON article_shares(article_id)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS stats_snapshots (
      cache_key TEXT PRIMARY KEY,
      body TEXT NOT NULL,
      stored_at INTEGER NOT NULL
    )`),
  ])
  // Columns added after the table first shipped — safe no-ops when they already exist
  for (const column of [
    `country TEXT NOT NULL DEFAULT ''`,
    `device TEXT NOT NULL DEFAULT ''`,
    `session_id TEXT NOT NULL DEFAULT ''`,
    `source TEXT NOT NULL DEFAULT ''`,
    `hour INTEGER`,
  ]) {
    try {
      await env.DB.prepare(`ALTER TABLE page_views ADD COLUMN ${column}`).run()
    } catch {
      // column already exists
    }
  }
  try {
    await env.DB.prepare(
      `ALTER TABLE article_comments ADD COLUMN parent_id TEXT NOT NULL DEFAULT ''`,
    ).run()
  } catch {
    // column already exists
  }
  statsAdsTablesReady = true
}

const STATS_SNAPSHOT_MS = 6 * 60 * 60 * 1000

function statsSnapshotKey(url: URL): string {
  const params = new URLSearchParams(url.searchParams)
  params.sort()
  const search = params.toString()
  return search ? `${url.pathname}?${search}` : url.pathname
}

/** One saved stats result for every region. The first open in 6 hours does the scan. */
async function readStatsSnapshot(env: Env, url: URL): Promise<Response | null> {
  const row = await env.DB.prepare(
    `SELECT body, stored_at FROM stats_snapshots WHERE cache_key = ?`,
  )
    .bind(statsSnapshotKey(url))
    .first<{ body: string; stored_at: number }>()
  if (!row || Date.now() - row.stored_at > STATS_SNAPSHOT_MS) return null
  return json(JSON.parse(row.body), { headers: { 'Cache-Control': 'private, no-store' } })
}

async function saveStatsSnapshot(env: Env, url: URL, payload: unknown): Promise<Response> {
  const body = JSON.stringify(payload)
  await env.DB.prepare(
    `INSERT INTO stats_snapshots (cache_key, body, stored_at) VALUES (?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET body = excluded.body, stored_at = excluded.stored_at`,
  )
    .bind(statsSnapshotKey(url), body, Date.now())
    .run()
  return json(payload, { headers: { 'Cache-Control': 'private, no-store' } })
}

type CommentRow = {
  id: string
  article_id: string
  author_name: string
  author_email: string
  body: string
  status: string
  visitor_id: string
  parent_id: string | null
  created_at: number
  reviewed_at: number | null
  reviewed_by: string
}

function mapComment(row: CommentRow, opts?: { includeEmail?: boolean }) {
  return {
    id: row.id,
    articleId: row.article_id,
    parentId: row.parent_id || null,
    authorName: row.author_name,
    ...(opts?.includeEmail ? { authorEmail: row.author_email } : {}),
    body: row.body,
    status: row.status,
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at,
    reviewedBy: row.reviewed_by,
  }
}

type AdRow = {
  id: string
  name: string
  placement: string
  image_url: string
  target_url: string
  html: string
  active: number
  starts_at: number | null
  ends_at: number | null
  impressions: number
  clicks: number
  created_at: number
  updated_at: number
}

function mapAd(row: AdRow) {
  return {
    id: row.id,
    name: row.name,
    placement: row.placement,
    imageUrl: rewriteMediaUrls(row.image_url),
    targetUrl: normalizeExternalUrl(row.target_url),
    html: row.html,
    active: Boolean(row.active),
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    impressions: row.impressions,
    clicks: row.clicks,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

let teamApplicationsReady = false

async function ensureTeamApplicationsTable(env: Env) {
  if (teamApplicationsReady) return
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS team_applications (
      id TEXT PRIMARY KEY,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      email TEXT NOT NULL,
      instagram TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL,
      why TEXT NOT NULL,
      portfolio_url TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'new',
      created_at INTEGER NOT NULL
    )`,
  ).run()
  teamApplicationsReady = true
}

let teamPageTableReady = false

async function ensureTeamPageTable(env: Env) {
  if (teamPageTableReady) return
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS team_page_members (
      id TEXT PRIMARY KEY,
      author_id TEXT NOT NULL DEFAULT '',
      user_id TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      role_title TEXT NOT NULL DEFAULT '',
      bio TEXT NOT NULL DEFAULT '',
      avatar TEXT NOT NULL DEFAULT '',
      twitter TEXT NOT NULL DEFAULT '',
      instagram TEXT NOT NULL DEFAULT '',
      linkedin TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`,
  ).run()
  try {
    await env.DB.prepare(
      `ALTER TABLE team_page_members ADD COLUMN user_id TEXT NOT NULL DEFAULT ''`,
    ).run()
  } catch {
    // column already exists
  }
  try {
    await env.DB.prepare(
      `CREATE INDEX IF NOT EXISTS idx_team_page_sort ON team_page_members(sort_order)`,
    ).run()
  } catch {
    // index may already exist
  }
  teamPageTableReady = true
}

type TeamPageMemberRow = {
  id: string
  author_id: string
  user_id?: string
  name: string
  role_title: string
  bio: string
  avatar: string
  twitter: string
  instagram: string
  linkedin: string
  sort_order: number
  created_at: number
  updated_at: number
}

function mapTeamPageMember(row: TeamPageMemberRow, articleCount = 0) {
  return {
    id: row.id,
    authorId: row.author_id || '',
    userId: row.user_id || '',
    name: row.name,
    roleTitle: publicTeamRoleTitle(row.role_title || ''),
    bio: row.bio || '',
    avatar: rewriteMediaUrls(row.avatar || ''),
    twitter: row.twitter || '',
    instagram: row.instagram || '',
    linkedin: row.linkedin || '',
    sortOrder: row.sort_order ?? 0,
    articleCount,
  }
}

async function articleCountsByAuthor(env: Env): Promise<{
  byAuthorId: Map<string, number>
  byName: Map<string, number>
}> {
  const [byIdRows, byNameRows] = await Promise.all([
    env.DB.prepare(
      `SELECT author_id AS k, COUNT(*) AS c FROM articles
       WHERE status = 'published' AND author_id != ''
       GROUP BY author_id`,
    ).all<{ k: string; c: number }>(),
    env.DB.prepare(
      `SELECT author AS k, COUNT(*) AS c FROM articles
       WHERE status = 'published' AND author != ''
       GROUP BY author`,
    ).all<{ k: string; c: number }>(),
  ])
  const byAuthorId = new Map(
    (byIdRows.results || []).map((r) => [r.k, Number(r.c) || 0]),
  )
  const byName = new Map<string, number>()
  for (const r of byNameRows.results || []) {
    const key = normalizeTeamPersonName(r.k || '')
    if (!key) continue
    byName.set(key, (byName.get(key) || 0) + (Number(r.c) || 0))
  }
  return { byAuthorId, byName }
}

function teamMemberArticleCount(
  member: { author_id?: string; name: string },
  counts: { byAuthorId: Map<string, number>; byName: Map<string, number> },
): number {
  let total = 0
  if (member.author_id) total += counts.byAuthorId.get(member.author_id) || 0
  const nameKey = normalizeTeamPersonName(member.name || '')
  if (nameKey) {
    const byName = counts.byName.get(nameKey) || 0
    // Prefer the larger signal; avoid double-counting when both id and name match same set
    total = Math.max(total, byName)
  }
  return total
}

/** CMS login roles must not appear as public Meet the Team titles. */
function publicTeamRoleTitle(title: string): string {
  const t = title.trim()
  if (!t) return ''
  if (/^(admin|editor|seo|author)$/i.test(t)) return ''
  return t
}

/** Strip "Name | Role" suffixes so staff vs author profiles match the same person. */
function normalizeTeamPersonName(name: string): string {
  return name.replace(/\s*\|\s*.*$/, '').trim().toLowerCase()
}

function escapeEmailHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function applicationReplyHtml(firstName: string, message: string): string {
  const name = escapeEmailHtml(firstName.trim() || 'there')
  const body = escapeEmailHtml(message).replace(/\n/g, '<br>')
  return `<!DOCTYPE html>
<html>
<body style="margin:0;background:#f4f4f5;font-family:Georgia,serif;">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px;">
    <table width="560" style="max-width:560px;background:#ffffff;border-radius:16px;padding:32px;">
      <tr><td>
        <p style="margin:0 0 16px;font-family:Arial,sans-serif;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#c8102e;font-weight:700;">The Fastest Sector</p>
        <p style="margin:0 0 16px;font-size:16px;color:#1a1a1a;">Hi ${name},</p>
        <p style="margin:0;font-size:16px;line-height:1.7;color:#1a1a1a;">${body}</p>
        <p style="margin:28px 0 0;font-size:14px;color:#666;">The Fastest Sector</p>
      </td></tr>
    </table>
  </td></tr></table>
</body>
</html>`
}

export async function publishDueScheduled(
  env: Env,
): Promise<{ published: boolean; ids: string[] }> {
  await ensureSlackColumns(env)
  await ensureDiscordColumns(env)
  const now = Date.now()
  const slackOn = slackEnabled(env) ? 1 : 0
  const discordOn = discordEnabled(env) ? 1 : 0
  const { results } = await env.DB.prepare(
    `UPDATE articles
     SET status = 'published',
         published_at = scheduled_at,
         updated_at = ?,
         slack_pending = CASE WHEN ? = 1 AND slack_notified_at IS NULL THEN 1 ELSE slack_pending END,
         discord_pending = CASE WHEN ? = 1 AND discord_notified_at IS NULL THEN 1 ELSE discord_pending END
     WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= ?
     RETURNING id`,
  )
    .bind(now, slackOn, discordOn, now)
    .all<{ id: string }>()
  const ids = (results || []).map((row) => row.id)
  return { published: ids.length > 0, ids }
}

export async function handleApi(
  request: Request,
  env: Env,
  url: URL,
  ctx?: Pick<ExecutionContext, 'waitUntil'>,
): Promise<Response | null> {
  if (!url.pathname.startsWith('/api/')) return null

  const path = url.pathname
  const method = request.method
  const secure = url.protocol === 'https:'

  try {
    await ensureArticleEditorColumns(env)
    await ensureSlackColumns(env)
    await ensureDiscordColumns(env)
    await ensureStatsAdsTables(env)
    await ensureTeamPageTable(env)
    await ensureScheduleTable(env.DB)

    const pollResponse = await handlePollApi(request, env, url)
    if (pollResponse) return pollResponse

    // --- Public race calendar (D1 snapshot; the daily cron refreshes it) ---
    if (path === '/api/schedule' && method === 'GET') {
      const snapshot = await readScheduleSnapshot(env.DB)
      return json({
        events: withStatus(sortEventsChronologically(snapshot.events)),
        syncedAt: snapshot.syncedAt,
        sources: snapshot.sources,
      })
    }

    if (path === '/api/pillar' && method === 'GET') {
      const requestPath = (url.searchParams.get('path') || '/').split('?')[0]
      const normalized = requestPath.startsWith('/') ? requestPath : `/${requestPath}`
      const view = await cachedResolvePillar(env, normalized, ctx)
      if (!view) return json({ error: 'Not found' }, { status: 404 })
      return json(view, { headers: { 'Cache-Control': 'public, max-age=300' } })
    }

    // --- Public championship standings (cached D1 snapshots for F1 + feeder/other series) ---
    if (path === '/api/standings' && method === 'GET') {
      const rawSeries = url.searchParams.get('series')
      const series = rawSeries === 'formula-1' ? 'f1' : rawSeries
      if (!series || (series !== 'f1' && !STANDINGS_SERIES.includes(series as StandingsSeries))) {
        return json({ error: 'Unknown series' }, { status: 400 })
      }
      const data = await readStoredStandings(env.DB, series)
      if (!data) return json({ error: 'Standings are not available right now' }, { status: 502 })
      const stale = Date.now() - data.fetchedAt >= 60 * 60 * 1000
      return json(
        { ...data, stale },
        { headers: { 'Cache-Control': 'public, max-age=300' } },
      )
    }

    if (path === '/api/schedule/refresh' && method === 'POST') {
      const auth = await requireUser(request, env, 'manage_settings')
      if ('error' in auth) return auth.error
      if (auth.user.role !== 'admin') return json({ error: 'Forbidden' }, { status: 403 })
      const synced = await syncSchedule(env.DB)
      return json({
        ok: true,
        changed: synced.changed,
        events: withStatus(synced.events),
        syncedAt: synced.syncedAt,
        sources: synced.sources,
      })
    }

    // --- Auth ---
    if (path === '/api/auth/login' && method === 'POST') {
      const body = await parseJson<{ email?: string; password?: string }>(request)
      const email = body?.email?.trim().toLowerCase() || ''
      const password = body?.password || ''
      if (!email || !password) return json({ error: 'Email and password required' }, { status: 400 })
      if (!env.SESSION_SECRET) {
        return json({ error: 'SESSION_SECRET is not configured on the Worker' }, { status: 503 })
      }
      const row = await env.DB.prepare(
        'SELECT id, email, password_hash, display_name, role FROM users WHERE email = ?',
      )
        .bind(email)
        .first<{ id: string; email: string; password_hash: string; display_name: string; role: UserRole }>()
      if (!row || !(await verifyPassword(password, row.password_hash))) {
        return json({ error: 'Invalid email or password' }, { status: 401 })
      }
      const user: SessionUser = {
        id: row.id,
        email: row.email,
        displayName: row.display_name,
        role: row.role,
      }
      const token = await createSessionToken(user, env.SESSION_SECRET)
      return json(
        { user: { uid: user.id, email: user.email, displayName: user.displayName, role: user.role } },
        { headers: { 'Set-Cookie': sessionCookie(token, secure) } },
      )
    }

    if (path === '/api/auth/logout' && method === 'POST') {
      return json({ ok: true }, { headers: { 'Set-Cookie': clearSessionCookie(secure) } })
    }

    if (path === '/api/auth/me' && method === 'GET') {
      const user = await getSessionUser(request, env)
      if (!user) return json({ user: null })
      return json({
        user: { uid: user.id, email: user.email, displayName: user.displayName, role: user.role },
      })
    }

    if (path === '/api/auth/signup' && method === 'POST') {
      const body = await parseJson<{
        inviteId?: string
        email?: string
        password?: string
        displayName?: string
      }>(request)
      const inviteId = body?.inviteId?.trim() || ''
      const email = body?.email?.trim().toLowerCase() || ''
      const password = body?.password || ''
      const displayName = body?.displayName?.trim() || email.split('@')[0] || 'User'
      if (!inviteId || !email || !password) {
        return json({ error: 'Invite, email, and password required' }, { status: 400 })
      }
      if (!env.SESSION_SECRET) {
        return json({ error: 'SESSION_SECRET is not configured on the Worker' }, { status: 503 })
      }
      const invite = await env.DB.prepare(
        'SELECT id, email, role, used FROM invites WHERE id = ?',
      )
        .bind(inviteId)
        .first<{ id: string; email: string; role: UserRole; used: number }>()
      if (!invite || invite.used) return json({ error: 'Invalid or used invite' }, { status: 400 })
      if (invite.email.trim().toLowerCase() !== email) {
        return json({ error: 'Email does not match invite' }, { status: 400 })
      }
      const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first()
      if (existing) return json({ error: 'Account already exists' }, { status: 409 })
      const userId = id()
      const passwordHash = await hashPassword(password)
      const now = Date.now()
      await env.DB.batch([
        env.DB.prepare(
          'INSERT INTO users (id, email, password_hash, display_name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        ).bind(userId, email, passwordHash, displayName, invite.role, now),
        env.DB.prepare('UPDATE invites SET used = 1 WHERE id = ?').bind(inviteId),
      ])
      const user: SessionUser = { id: userId, email, displayName, role: invite.role }
      const token = await createSessionToken(user, env.SESSION_SECRET)
      return json(
        { user: { uid: user.id, email: user.email, displayName: user.displayName, role: user.role } },
        { headers: { 'Set-Cookie': sessionCookie(token, secure) } },
      )
    }

    if (path === '/api/auth/forgot' && method === 'POST') {
      await ensurePasswordResetsTable(env)
      const body = await parseJson<{ email?: string }>(request)
      const email = body?.email?.trim().toLowerCase() || ''
      // Always return ok to avoid account enumeration
      const okResponse = () => json({ ok: true })
      if (!email) return okResponse()

      const user = await env.DB.prepare(
        'SELECT id, email FROM users WHERE email = ?',
      )
        .bind(email)
        .first<{ id: string; email: string }>()
      if (!user) return okResponse()

      const apiKey = env.RESEND_API_KEY
      if (!apiKey) {
        return json(
          {
            error:
              'Password reset email is not configured. Add RESEND_API_KEY secret: npx wrangler secret put RESEND_API_KEY',
          },
          { status: 503 },
        )
      }

      const now = Date.now()
      const tokenId = id()
      const expiresAt = now + 60 * 60 * 1000
      await env.DB.batch([
        env.DB.prepare(
          'UPDATE password_resets SET used = 1 WHERE email = ? AND used = 0',
        ).bind(email),
        env.DB.prepare(
          `INSERT INTO password_resets (id, user_id, email, expires_at, used, created_at)
           VALUES (?, ?, ?, ?, 0, ?)`,
        ).bind(tokenId, user.id, email, expiresAt, now),
      ])

      const origin = url.origin.replace(/\/$/, '')
      const resetUrl = `${origin}/admin/reset?token=${encodeURIComponent(tokenId)}`
      const from = env.NEWSLETTER_FROM || 'The Fastest Sector <noreply@thefastestsector.com>'
      const sent = await sendTransactionalEmail({
        apiKey,
        from,
        to: email,
        subject: 'Reset your The Fastest Sector password',
        html: passwordResetEmailHtml(resetUrl),
      })
      if (!('ok' in sent && sent.ok)) {
        return json(
          { error: 'error' in sent ? sent.error : 'Failed to send reset email' },
          { status: 'error' in sent ? sent.status : 502 },
        )
      }
      return okResponse()
    }

    const resetTokenMatch = path.match(/^\/api\/auth\/reset\/([^/]+)$/)
    if (resetTokenMatch && method === 'GET') {
      await ensurePasswordResetsTable(env)
      const tokenId = decodeURIComponent(resetTokenMatch[1])
      const row = await env.DB.prepare(
        'SELECT id, email, expires_at, used FROM password_resets WHERE id = ?',
      )
        .bind(tokenId)
        .first<{ id: string; email: string; expires_at: number; used: number }>()
      if (!row || row.used || row.expires_at < Date.now()) {
        return json({ error: 'Invalid or expired reset link' }, { status: 404 })
      }
      return json({ email: row.email })
    }

    if (path === '/api/auth/reset' && method === 'POST') {
      await ensurePasswordResetsTable(env)
      const body = await parseJson<{ token?: string; password?: string }>(request)
      const tokenId = body?.token?.trim() || ''
      const password = body?.password || ''
      if (!tokenId || !password) {
        return json({ error: 'Token and password required' }, { status: 400 })
      }
      if (password.length < 6) {
        return json({ error: 'Password must be at least 6 characters' }, { status: 400 })
      }
      if (!env.SESSION_SECRET) {
        return json({ error: 'SESSION_SECRET is not configured on the Worker' }, { status: 503 })
      }

      const row = await env.DB.prepare(
        `SELECT id, user_id, email, expires_at, used FROM password_resets WHERE id = ?`,
      )
        .bind(tokenId)
        .first<{ id: string; user_id: string; email: string; expires_at: number; used: number }>()
      if (!row || row.used || row.expires_at < Date.now()) {
        return json({ error: 'Invalid or expired reset link' }, { status: 400 })
      }

      const user = await env.DB.prepare(
        'SELECT id, email, display_name, role FROM users WHERE id = ?',
      )
        .bind(row.user_id)
        .first<{ id: string; email: string; display_name: string; role: UserRole }>()
      if (!user) {
        return json({ error: 'Account not found' }, { status: 404 })
      }

      const passwordHash = await hashPassword(password)
      await env.DB.batch([
        env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(
          passwordHash,
          user.id,
        ),
        env.DB.prepare('UPDATE password_resets SET used = 1 WHERE id = ?').bind(tokenId),
        env.DB.prepare(
          'UPDATE password_resets SET used = 1 WHERE email = ? AND used = 0',
        ).bind(row.email),
      ])

      const sessionUser: SessionUser = {
        id: user.id,
        email: user.email,
        displayName: user.display_name,
        role: user.role,
      }
      const sessionToken = await createSessionToken(sessionUser, env.SESSION_SECRET)
      return json(
        {
          user: {
            uid: sessionUser.id,
            email: sessionUser.email,
            displayName: sessionUser.displayName,
            role: sessionUser.role,
          },
        },
        { headers: { 'Set-Cookie': sessionCookie(sessionToken, secure) } },
      )
    }

    // --- Upload ---
    if (path === '/api/upload' && method === 'POST') {
      const auth = await requireUser(request, env, 'manage_media')
      if ('error' in auth) return auth.error
      const formData = await request.formData()
      const file = formData.get('file') as unknown as File | null
      if (!file) return json({ error: 'Missing file' }, { status: 400 })
      const type = file.type || ''
      const nameLower = file.name.toLowerCase()
      const isVideo =
        type.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogv)$/i.test(nameLower)
      const isImage =
        type.startsWith('image/') || /\.(gif|jpe?g|png|webp|avif|svg)$/i.test(nameLower)
      if (!isVideo && !isImage) {
        return json({ error: 'Only images, GIFs, and videos are allowed' }, { status: 400 })
      }
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_')
      const folder = isVideo ? 'videos' : 'images'
      const key = `${folder}/${Date.now()}_${safeName}`
      await env.IMAGES.put(key, file.stream(), {
        httpMetadata: { contentType: file.type || 'application/octet-stream' },
      })
      // Same-origin path served by the Worker from R2 (works in local + production)
      return json({ url: `/media/${key}` })
    }

    // --- Newsletter send ---
    if (path === '/api/sector-sweep/issues' && method === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT id, subject, preview_text, sent_at, updated_at
         FROM newsletters
         WHERE status = 'sent'
         ORDER BY COALESCE(sent_at, updated_at) DESC
         LIMIT 50`,
      ).all<{
        id: string
        subject: string
        preview_text: string
        sent_at: number | null
        updated_at: number
      }>()
      return json(
        {
          issues: (results || []).map((n) => ({
            id: n.id,
            subject: n.subject,
            previewText: n.preview_text || '',
            sentAt: n.sent_at ?? n.updated_at,
            url: `/sector-sweep/issues/${encodeURIComponent(n.id)}`,
          })),
        },
        { headers: { 'Cache-Control': 'public, max-age=60' } },
      )
    }

    if (path === '/api/newsletter/status' && method === 'GET') {
      return json({
        configured: Boolean(env.RESEND_API_KEY),
        from: env.NEWSLETTER_FROM || 'The Fastest Sector <noreply@thefastestsector.com>',
      })
    }

    if (path === '/api/newsletter/send' && method === 'POST') {
      const auth = await requireUser(request, env, 'manage_newsletter')
      if ('error' in auth) return auth.error
      const apiKey = env.RESEND_API_KEY
      if (!apiKey) {
        return json(
          {
            error:
              'Newsletter sending is not configured. Add RESEND_API_KEY secret: npx wrangler secret put RESEND_API_KEY',
          },
          { status: 503 },
        )
      }
      const body = await parseJson<{
        subject?: string
        html?: string
        previewText?: string
        emails?: unknown
        newsletterId?: string
        markSent?: boolean
      }>(request)
      const subject = (body?.subject ?? '').trim()
      const html = (body?.html ?? '').trim()
      const previewText = (body?.previewText ?? '').trim()
      const newsletterId = typeof body?.newsletterId === 'string' ? body.newsletterId.trim() : ''
      const markSent = body?.markSent === true
      const siteOrigin = isStagingEnv(env) ? url.origin : CANONICAL_ORIGIN

      let viewInBrowserUrl: string | undefined
      let previous: { status: string; sent_at: number | null } | null = null
      if (newsletterId) {
        const existing = await env.DB.prepare(
          'SELECT id, status, sent_at FROM newsletters WHERE id = ?',
        )
          .bind(newsletterId)
          .first<{ id: string; status: string; sent_at: number | null }>()
        if (!existing) return json({ error: 'Not found' }, { status: 404 })
        viewInBrowserUrl = newsletterIssueUrl(siteOrigin, existing.id)
        if (markSent) {
          previous = { status: existing.status, sent_at: existing.sent_at }
          const now = Date.now()
          await env.DB.prepare(
            `UPDATE newsletters SET subject=?, preview_text=?, content=?, status='sent', sent_at=?, updated_at=? WHERE id=?`,
          )
            .bind(subject, previewText, html, now, now, existing.id)
            .run()
        }
      }

      const restore = async () => {
        if (!newsletterId || !previous) return
        await env.DB.prepare(
          `UPDATE newsletters SET status=?, sent_at=?, updated_at=? WHERE id=?`,
        )
          .bind(previous.status, previous.sent_at, Date.now(), newsletterId)
          .run()
      }

      let result: Awaited<ReturnType<typeof sendViaResend>>
      try {
        result = await sendViaResend({
          apiKey,
          from: env.NEWSLETTER_FROM || 'The Fastest Sector <noreply@thefastestsector.com>',
          subject,
          html,
          previewText,
          emails: body?.emails ?? [],
          secret: env.SESSION_SECRET,
          siteOrigin,
          viewInBrowserUrl,
        })
      } catch (err) {
        await restore()
        throw err
      }
      if ('error' in result) {
        await restore()
        return json({ error: result.error }, { status: result.status })
      }
      if (markSent && newsletterId) {
        await env.DB.prepare(
          `UPDATE newsletters SET recipient_count=?, updated_at=? WHERE id=?`,
        )
          .bind(result.sent, Date.now(), newsletterId)
          .run()
      }
      return json({ sent: result.sent })
    }

    // --- Forms (public) ---
    if (path === '/api/contact' && method === 'POST') {
      const body = await parseJson<{
        name?: string
        email?: string
        subject?: string
        foundUs?: string
        message?: string
      }>(request)
      if (!body?.name?.trim() || !body?.email?.trim() || !body?.message?.trim()) {
        return json({ error: 'Name, email, and message required' }, { status: 400 })
      }
      await env.DB.prepare(
        `INSERT INTO contact_submissions (id, name, email, subject, found_us, message, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'new', ?)`,
      )
        .bind(
          id(),
          body.name.trim(),
          body.email.trim().toLowerCase(),
          body.subject?.trim() || '',
          body.foundUs?.trim() || '',
          body.message.trim(),
          Date.now(),
        )
        .run()
      return json({ ok: true })
    }

    if (path === '/api/newsletter/subscribe' && method === 'POST') {
      const body = await parseJson<{ email?: string; source?: string; edition?: string }>(request)
      const email = body?.email?.trim().toLowerCase() || ''
      if (!email || !email.includes('@')) return json({ error: 'Valid email required' }, { status: 400 })
      const existing = await env.DB.prepare(
        'SELECT id, status FROM newsletter_subscribers WHERE email = ?',
      )
        .bind(email)
        .first<{ id: string; status: string }>()
      if (!existing) {
        await env.DB.prepare(
          `INSERT INTO newsletter_subscribers (id, email, source, edition, status, created_at)
           VALUES (?, ?, ?, 'all', 'active', ?)`,
        )
          .bind(id(), email, body?.source || 'footer', Date.now())
          .run()
      } else if (existing.status === 'unsubscribed') {
        // Re-subscribe after an unsubscribe
        await env.DB.prepare(
          `UPDATE newsletter_subscribers SET status = 'active', source = ?, edition = 'all' WHERE id = ?`,
        )
          .bind(body?.source || 'footer', existing.id)
          .run()
      }
      return json({ ok: true })
    }

    // One-click / signed-link unsubscribe (public)
    if (path === '/api/newsletter/unsubscribe' && (method === 'GET' || method === 'POST')) {
      let email = ''
      let token = ''
      if (method === 'GET') {
        email = (url.searchParams.get('e') || url.searchParams.get('email') || '').trim().toLowerCase()
        token = (url.searchParams.get('t') || url.searchParams.get('token') || '').trim()
      } else {
        const ct = request.headers.get('content-type') || ''
        if (ct.includes('application/json')) {
          const body = await parseJson<{ email?: string; e?: string; token?: string; t?: string }>(request)
          email = (body?.email || body?.e || '').trim().toLowerCase()
          token = (body?.token || body?.t || '').trim()
        } else {
          const raw = await request.text()
          const params = new URLSearchParams(raw)
          email = (params.get('e') || params.get('email') || '').trim().toLowerCase()
          token = (params.get('t') || params.get('token') || '').trim()
        }
      }
      if (!email || !email.includes('@') || !token) {
        return json({ error: 'Invalid unsubscribe link' }, { status: 400 })
      }
      if (!env.SESSION_SECRET) {
        return json({ error: 'Unsubscribe is not configured' }, { status: 503 })
      }
      const ok = await verifyUnsubscribeToken(email, token, env.SESSION_SECRET)
      if (!ok) return json({ error: 'Invalid or expired unsubscribe link' }, { status: 403 })

      const row = await env.DB.prepare('SELECT id, status FROM newsletter_subscribers WHERE email = ?')
        .bind(email)
        .first<{ id: string; status: string }>()
      if (row && row.status !== 'unsubscribed') {
        await env.DB.prepare(
          `UPDATE newsletter_subscribers SET status = 'unsubscribed' WHERE id = ?`,
        )
          .bind(row.id)
          .run()
      }
      return json({ ok: true, email, status: 'unsubscribed' })
    }

    if (path === '/api/join' && method === 'GET') {
      const auth = await requireUser(request, env, 'manage_users')
      if ('error' in auth) return auth.error
      await ensureTeamApplicationsTable(env)
      const { results } = await env.DB.prepare(
        `SELECT id, first_name, last_name, email, instagram, role, why, portfolio_url, status, created_at
         FROM team_applications ORDER BY created_at DESC LIMIT 200`,
      ).all<{
        id: string
        first_name: string
        last_name: string
        email: string
        instagram: string
        role: string
        why: string
        portfolio_url: string
        status: string
        created_at: number
      }>()
      return json({
        applications: (results ?? []).map((row) => ({
          id: row.id,
          firstName: row.first_name,
          lastName: row.last_name,
          email: row.email,
          instagram: row.instagram,
          role: row.role,
          why: row.why,
          portfolioUrl: row.portfolio_url,
          status: row.status,
          createdAt: row.created_at,
        })),
      })
    }

    const joinReply = path.match(/^\/api\/join\/([^/]+)\/reply$/)
    if (joinReply && method === 'POST') {
      const auth = await requireUser(request, env, 'manage_users')
      if ('error' in auth) return auth.error
      const apiKey = env.RESEND_API_KEY
      if (!apiKey) {
        return json({ error: 'Email sending is not configured.' }, { status: 503 })
      }
      const body = await parseJson<{ subject?: string; message?: string; markReviewed?: boolean }>(request)
      const subject = (body?.subject || '').trim().slice(0, 200)
      const message = (body?.message || '').trim().slice(0, 8000)
      const markReviewed = body?.markReviewed === true
      if (!subject || !message) return json({ error: 'Subject and message are required' }, { status: 400 })
      await ensureTeamApplicationsTable(env)
      const applicant = await env.DB.prepare(
        `SELECT first_name, email FROM team_applications WHERE id = ?`,
      )
        .bind(joinReply[1])
        .first<{ first_name: string; email: string }>()
      if (!applicant) return json({ error: 'Not found' }, { status: 404 })
      const from = env.NEWSLETTER_FROM || 'The Fastest Sector <noreply@thefastestsector.com>'
      const sent = await sendTransactionalEmail({
        apiKey,
        from,
        to: applicant.email,
        subject,
        html: applicationReplyHtml(applicant.first_name, message),
      })
      if (!('ok' in sent && sent.ok)) {
        return json(
          { error: 'error' in sent ? sent.error : 'Failed to send email' },
          { status: 'error' in sent ? sent.status : 502 },
        )
      }
      if (markReviewed) {
        await env.DB.prepare(`UPDATE team_applications SET status = 'reviewed' WHERE id = ?`)
          .bind(joinReply[1])
          .run()
      }
      return json({ ok: true, to: applicant.email, status: markReviewed ? 'reviewed' : undefined })
    }

    const joinStatus = path.match(/^\/api\/join\/([^/]+)$/)
    if (joinStatus && method === 'PATCH') {
      const auth = await requireUser(request, env, 'manage_users')
      if ('error' in auth) return auth.error
      const body = await parseJson<{ status?: string }>(request)
      const status = body?.status === 'reviewed' || body?.status === 'new' ? body.status : ''
      if (!status) return json({ error: 'Status must be new or reviewed' }, { status: 400 })
      await ensureTeamApplicationsTable(env)
      const updated = await env.DB.prepare(
        `UPDATE team_applications SET status = ? WHERE id = ?`,
      )
        .bind(status, joinStatus[1])
        .run()
      if (!updated.meta.changes) return json({ error: 'Not found' }, { status: 404 })
      return json({ ok: true, status })
    }

    if (joinStatus && method === 'DELETE') {
      const auth = await requireUser(request, env, 'manage_users')
      if ('error' in auth) return auth.error
      await ensureTeamApplicationsTable(env)
      const existing = await env.DB.prepare(
        `SELECT status FROM team_applications WHERE id = ?`,
      )
        .bind(joinStatus[1])
        .first<{ status: string }>()
      if (!existing) return json({ error: 'Not found' }, { status: 404 })
      if (existing.status !== 'reviewed') {
        return json({ error: 'Review the application before deleting it' }, { status: 409 })
      }
      await env.DB.prepare(`DELETE FROM team_applications WHERE id = ? AND status = 'reviewed'`)
        .bind(joinStatus[1])
        .run()
      return json({ ok: true })
    }

    if (path === '/api/join' && method === 'POST') {
      await ensureTeamApplicationsTable(env)
      const body = await parseJson<{
        firstName?: string
        lastName?: string
        email?: string
        instagram?: string
        role?: string
        why?: string
        portfolioUrl?: string
      }>(request)
      if (!body?.firstName?.trim() || !body?.lastName?.trim() || !body?.email?.trim() || !body?.why?.trim()) {
        return json({ error: 'Required fields missing' }, { status: 400 })
      }
      await env.DB.prepare(
        `INSERT INTO team_applications
         (id, first_name, last_name, email, instagram, role, why, portfolio_url, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)`,
      )
        .bind(
          id(),
          body.firstName.trim(),
          body.lastName.trim(),
          body.email.trim().toLowerCase(),
          body.instagram?.trim() || '',
          body.role || 'writer',
          body.why.trim(),
          body.portfolioUrl?.trim() || '',
          Date.now(),
        )
        .run()
      return json({ ok: true })
    }

    // --- Analytics tracking (public), counted the way Google Analytics counts ---
    if (path === '/api/track' && method === 'POST') {
      await ensureStatsAdsTables(env)
      const body = await parseJson<{
        path?: string
        visitorId?: string
        sessionId?: string
        source?: string
      }>(request)
      const pagePath = (body?.path || '').slice(0, 500)
      if (
        !pagePath ||
        !pagePath.startsWith('/') ||
        pagePath.startsWith('/admin') ||
        LEGACY_WP_PATH.test(pagePath) ||
        isBotRequest(request)
      ) {
        return json({ ok: true })
      }
      const now = Date.now()
      const { day, hour } = reportingDayHour(now)
      const cf = (request as Request & { cf?: { country?: string } }).cf
      const country = typeof cf?.country === 'string' ? cf.country.toUpperCase().slice(0, 2) : ''
      await env.DB.prepare(
        `INSERT INTO page_views
           (id, path, article_slug, referrer, visitor_id, session_id, source, country, device, day, hour, created_at)
         VALUES (?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          id(),
          pagePath,
          articleSlugFromPath(pagePath),
          String(body?.visitorId || '').slice(0, 64),
          String(body?.sessionId || '').slice(0, 64),
          normalizeSource(String(body?.source || '').slice(0, 200)),
          country,
          deviceFromUserAgent(request.headers.get('User-Agent') || ''),
          day,
          hour,
          now,
        )
        .run()
      return json({ ok: true })
    }

    // --- Stats (staff) ---
    if (path === '/api/stats/traffic' && method === 'GET') {
      const auth = await requireUser(request, env, 'view_stats')
      if ('error' in auth) return auth.error
      await ensureStatsAdsTables(env)
      const cachedStats = await readStatsSnapshot(env, url)
      if (cachedStats) return cachedStats
      const days = Math.min(Math.max(Number(url.searchParams.get('days') || '30'), 1), 365)
      const since = Date.now() - days * 86_400_000
      const prevSince = since - days * 86_400_000
      const [daily, topPages, sources, totals, prevTotals, countries, devices, byWeekday, byHour] =
        await Promise.all([
          env.DB.prepare(
            `SELECT day, COUNT(*) AS views, ${USERS_SQL} AS visitors
             FROM page_views WHERE ${COUNTABLE} AND created_at >= ? GROUP BY day ORDER BY day ASC`,
          )
            .bind(since)
            .all<{ day: string; views: number; visitors: number }>(),
          env.DB.prepare(
            `SELECT pv.path, pv.article_slug, COUNT(*) AS views, a.title
             FROM page_views pv
             LEFT JOIN articles a ON a.slug = pv.article_slug AND pv.article_slug != ''
             WHERE ${COUNTABLE_PV} AND pv.created_at >= ?
             GROUP BY pv.path ORDER BY views DESC LIMIT 15`,
          )
            .bind(since)
            .all<{ path: string; article_slug: string; views: number; title: string | null }>(),
          // Older rows only have a referrer host; newer rows carry the GA-style session source.
          env.DB.prepare(
            `SELECT COALESCE(NULLIF(source, ''), referrer) AS source, COUNT(*) AS views,
                    ${SESSIONS_SQL} AS sessions
             FROM page_views WHERE ${COUNTABLE} AND created_at >= ?
             GROUP BY COALESCE(NULLIF(source, ''), referrer)`,
          )
            .bind(since)
            .all<{ source: string; views: number; sessions: number }>(),
          env.DB.prepare(
            `SELECT COUNT(*) AS views, ${USERS_SQL} AS visitors, ${SESSIONS_SQL} AS sessions
             FROM page_views WHERE ${COUNTABLE} AND created_at >= ?`,
          )
            .bind(since)
            .first<{ views: number; visitors: number; sessions: number }>(),
          env.DB.prepare(
            `SELECT COUNT(*) AS views, ${USERS_SQL} AS visitors, ${SESSIONS_SQL} AS sessions
             FROM page_views WHERE ${COUNTABLE} AND created_at >= ? AND created_at < ?`,
          )
            .bind(prevSince, since)
            .first<{ views: number; visitors: number; sessions: number }>(),
          env.DB.prepare(
            `SELECT country, COUNT(*) AS views, ${USERS_SQL} AS visitors
             FROM page_views WHERE ${COUNTABLE} AND created_at >= ? AND country != ''
             GROUP BY country ORDER BY views DESC LIMIT 12`,
          )
            .bind(since)
            .all<{ country: string; views: number; visitors: number }>(),
          env.DB.prepare(
            `SELECT device, COUNT(*) AS views FROM page_views
             WHERE ${COUNTABLE} AND created_at >= ? AND device != ''
             GROUP BY device ORDER BY views DESC`,
          )
            .bind(since)
            .all<{ device: string; views: number }>(),
          env.DB.prepare(
            `SELECT CAST(strftime('%w', day) AS INTEGER) AS weekday, COUNT(*) AS views
             FROM page_views WHERE ${COUNTABLE} AND created_at >= ? GROUP BY weekday ORDER BY weekday`,
          )
            .bind(since)
            .all<{ weekday: number; views: number }>(),
          env.DB.prepare(
            `SELECT ${HOUR_SQL} AS hour, COUNT(*) AS views
             FROM page_views WHERE ${COUNTABLE} AND created_at >= ? GROUP BY 1 ORDER BY 1`,
          )
            .bind(since)
            .all<{ hour: number; views: number }>(),
        ])
      const bySource = new Map<string, number>()
      for (const row of sources.results || []) {
        const name = normalizeSource(row.source || '')
        if (name !== '(direct)') bySource.set(name, (bySource.get(name) || 0) + row.views)
      }
      const totalsOf = (t: { views: number; visitors: number; sessions: number } | null) => ({
        views: t?.views || 0,
        visitors: t?.visitors || 0,
        sessions: t?.sessions || 0,
      })
      return saveStatsSnapshot(env, url, {
        days,
        totals: totalsOf(totals),
        prevTotals: totalsOf(prevTotals),
        daily: daily.results || [],
        topPages: (topPages.results || []).map((p) => ({
          path: p.path,
          slug: p.article_slug,
          title: p.title || '',
          views: p.views,
        })),
        referrers: [...bySource.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 10)
          .map(([referrer, views]) => ({ referrer, views })),
        countries: countries.results || [],
        devices: devices.results || [],
        byWeekday: byWeekday.results || [],
        byHour: byHour.results || [],
      })
    }

    if (path === '/api/stats/insights' && method === 'GET') {
      const auth = await requireUser(request, env, 'view_stats')
      if ('error' in auth) return auth.error
      await ensureStatsAdsTables(env)
      const cachedStats = await readStatsSnapshot(env, url)
      if (cachedStats) return cachedStats
      const daysRaw = url.searchParams.get('days')
      const days =
        daysRaw === null || daysRaw === '' || daysRaw === 'all'
          ? null
          : Math.min(Math.max(Number(daysRaw) || 0, 1), 365)
      // "All time" is a since-epoch window so every query shares one shape.
      const since = days ? Date.now() - days * 86_400_000 : 0
      const monthLimit = days ? Math.max(1, Math.ceil(days / 30)) : 12

      const [allTime, bestDay, byCategory, byAuthor, monthly, subscribers, firstView] =
        await Promise.all([
          env.DB.prepare(
            `SELECT COUNT(*) AS views, ${USERS_SQL} AS visitors
             FROM page_views WHERE ${COUNTABLE} AND created_at >= ?`,
          )
            .bind(since)
            .first<{ views: number; visitors: number }>(),
          env.DB.prepare(
            `SELECT day, COUNT(*) AS views FROM page_views
             WHERE ${COUNTABLE} AND created_at >= ? GROUP BY day ORDER BY views DESC LIMIT 1`,
          )
            .bind(since)
            .first<{ day: string; views: number }>(),
          env.DB.prepare(
            `SELECT a.category, COUNT(*) AS views FROM page_views pv
             JOIN articles a ON a.slug = pv.article_slug
             WHERE pv.article_slug != '' AND pv.created_at >= ?
             GROUP BY a.category ORDER BY views DESC`,
          )
            .bind(since)
            .all<{ category: string; views: number }>(),
          env.DB.prepare(
            `SELECT a.author, COUNT(*) AS views FROM page_views pv
             JOIN articles a ON a.slug = pv.article_slug
             WHERE pv.article_slug != '' AND a.author != '' AND pv.created_at >= ?
             GROUP BY a.author ORDER BY views DESC LIMIT 10`,
          )
            .bind(since)
            .all<{ author: string; views: number }>(),
          env.DB.prepare(
            `SELECT strftime('%Y-%m', published_at / 1000, 'unixepoch') AS month, COUNT(*) AS posts
             FROM articles
             WHERE status = 'published' AND published_at IS NOT NULL AND published_at >= ?
             GROUP BY month ORDER BY month DESC LIMIT ?`,
          )
            .bind(since, monthLimit)
            .all<{ month: string; posts: number }>(),
          env.DB.prepare(
            `SELECT COUNT(*) AS count FROM newsletter_subscribers WHERE status != 'unsubscribed'`,
          ).first<{ count: number }>(),
          env.DB.prepare(`SELECT MIN(created_at) AS first FROM page_views`).first<{
            first: number | null
          }>(),
        ])
      return saveStatsSnapshot(env, url, {
        days,
        allTime: { views: allTime?.views || 0, visitors: allTime?.visitors || 0 },
        bestDay: bestDay || null,
        byCategory: byCategory.results || [],
        byAuthor: byAuthor.results || [],
        monthlyPosts: (monthly.results || []).reverse(),
        subscriberCount: subscribers?.count || 0,
        trackingSince: firstView?.first || null,
      })
    }

    // --- Per-article engagement stats (staff) ---
    if (path === '/api/stats/articles' && method === 'GET') {
      const auth = await requireUser(request, env, 'view_stats')
      if ('error' in auth) return auth.error
      await ensureStatsAdsTables(env)
      const cachedStats = await readStatsSnapshot(env, url)
      if (cachedStats) return cachedStats
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || '50'), 1), 200)
      const rows = await env.DB.prepare(
        `SELECT a.id, a.title, a.slug, a.category, a.status, a.published_at,
                COALESCE(v.views, 0) AS views,
                COALESCE(l.likes, 0) AS likes,
                COALESCE(c.comments, 0) AS comments,
                COALESCE(s.shares, 0) AS shares
         FROM articles a
         LEFT JOIN (
           SELECT article_slug AS slug, COUNT(*) AS views
           FROM page_views WHERE article_slug != '' AND created_at >= ? GROUP BY article_slug
         ) v ON v.slug = a.slug
         LEFT JOIN (
           SELECT article_id, COUNT(*) AS likes FROM article_likes GROUP BY article_id
         ) l ON l.article_id = a.id
         LEFT JOIN (
           SELECT article_id, COUNT(*) AS comments
           FROM article_comments WHERE status = 'approved' GROUP BY article_id
         ) c ON c.article_id = a.id
         LEFT JOIN (
           SELECT article_id, COUNT(*) AS shares FROM article_shares GROUP BY article_id
         ) s ON s.article_id = a.id
         WHERE a.status = 'published'
         ORDER BY views DESC, a.published_at DESC
         LIMIT ?`,
      )
        .bind(Date.now() - 90 * 24 * 60 * 60 * 1000, limit)
        .all<{
          id: string
          title: string
          slug: string
          category: string
          status: string
          published_at: number | null
          views: number
          likes: number
          comments: number
          shares: number
        }>()
      return saveStatsSnapshot(env, url, {
        articles: (rows.results || []).map((r) => ({
          id: r.id,
          title: r.title,
          slug: r.slug,
          category: r.category,
          status: r.status,
          publishedAt: r.published_at,
          views: r.views,
          likes: r.likes,
          comments: r.comments,
          shares: r.shares,
        })),
      })
    }

    // --- Ads ---
    if (path === '/api/ads/config' && method === 'GET') {
      const auth = await requireUser(request, env, 'manage_ads')
      if ('error' in auth) return auth.error
      const config = await getAdsConfig(env)
      return json({ config }, { headers: { 'Cache-Control': 'no-store' } })
    }

    if (path === '/api/ads/config' && method === 'PUT') {
      const auth = await requireUser(request, env, 'manage_ads')
      if ('error' in auth) return auth.error
      const body = await parseJson<unknown>(request)
      const validated = validateAdsConfigInput(body)
      if (!validated.ok) {
        return json({ error: validated.error }, { status: 400 })
      }
      await env.DB.prepare(
        `INSERT INTO settings (id, data_json) VALUES ('ads', ?)
         ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json`,
      )
        .bind(JSON.stringify(validated.config))
        .run()
      await purgePublicTags(env, ['articles'])
      return json({ ok: true, config: validated.config })
    }

    if (path === '/api/ads/active' && method === 'GET') {
      const placement = url.searchParams.get('placement') || 'article-sidebar'
      const noStore = { headers: { 'Cache-Control': 'no-store' } }
      const config = await getAdsConfig(env)
      if ((AD_PLACEMENTS as readonly string[]).includes(placement)) {
        const slot = config.slots[placement as AdPlacement]
        if (
          slot.mode === 'adsense' &&
          isValidPublisherId(config.publisherId) &&
          isValidAdUnitId(slot.adUnitId)
        ) {
          return json(
            {
              mode: 'adsense',
              publisherId: config.publisherId,
              adUnitId: slot.adUnitId,
              ad: null,
            },
            noStore,
          )
        }
        if (slot.mode === 'adsense') {
          return json({ mode: 'custom', ad: null }, noStore)
        }
      }

      const now = Date.now()
      const ad = await env.DB.prepare(
        `SELECT * FROM ads WHERE placement = ? AND active = 1
         AND (starts_at IS NULL OR starts_at <= ?)
         AND (ends_at IS NULL OR ends_at >= ?)
         ORDER BY RANDOM() LIMIT 1`,
      )
        .bind(placement, now, now)
        .first<AdRow>()
      if (!ad) return json({ mode: 'custom', ad: null }, noStore)
      await env.DB.prepare('UPDATE ads SET impressions = impressions + 1 WHERE id = ?')
        .bind(ad.id)
        .run()
      return json(
        {
          mode: 'custom',
          ad: {
            id: ad.id,
            placement: ad.placement,
            imageUrl: rewriteMediaUrls(ad.image_url),
            targetUrl: normalizeExternalUrl(ad.target_url),
            html: ad.html,
          },
        },
        noStore,
      )
    }

    const adClickMatch = path.match(/^\/api\/ads\/([^/]+)\/click$/)
    if (adClickMatch && method === 'POST') {
      await env.DB.prepare('UPDATE ads SET clicks = clicks + 1 WHERE id = ?')
        .bind(adClickMatch[1])
        .run()
      return json({ ok: true })
    }

    if (path === '/api/ads' && method === 'GET') {
      const auth = await requireUser(request, env, 'manage_ads')
      if ('error' in auth) return auth.error
      const { results } = await env.DB.prepare('SELECT * FROM ads ORDER BY created_at DESC').all<AdRow>()
      return json({ ads: (results || []).map(mapAd) })
    }

    if (path === '/api/ads' && method === 'POST') {
      const auth = await requireUser(request, env, 'manage_ads')
      if ('error' in auth) return auth.error
      const body = await parseJson<Record<string, unknown>>(request)
      if (!body?.name || !String(body.name).trim()) {
        return json({ error: 'Name required' }, { status: 400 })
      }
      const adId = id()
      const now = Date.now()
      await env.DB.prepare(
        `INSERT INTO ads (id, name, placement, image_url, target_url, html, active, starts_at, ends_at, impressions, clicks, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
      )
        .bind(
          adId,
          String(body.name).trim(),
          String(body.placement || 'article-sidebar'),
          String(body.imageUrl || ''),
          normalizeExternalUrl(String(body.targetUrl || '')),
          String(body.html || ''),
          body.active === false ? 0 : 1,
          (body.startsAt as number | null) ?? null,
          (body.endsAt as number | null) ?? null,
          now,
          now,
        )
        .run()
      return json({ id: adId })
    }

    const adMatch = path.match(/^\/api\/ads\/([^/]+)$/)
    if (adMatch) {
      const adId = adMatch[1]
      if (method === 'PATCH') {
        const auth = await requireUser(request, env, 'manage_ads')
        if ('error' in auth) return auth.error
        const body = await parseJson<Record<string, unknown>>(request)
        const existing = await env.DB.prepare('SELECT * FROM ads WHERE id = ?')
          .bind(adId)
          .first<AdRow>()
        if (!existing) return json({ error: 'Not found' }, { status: 404 })
        await env.DB.prepare(
          `UPDATE ads SET name=?, placement=?, image_url=?, target_url=?, html=?, active=?, starts_at=?, ends_at=?, updated_at=? WHERE id=?`,
        )
          .bind(
            body?.name !== undefined ? String(body.name) : existing.name,
            body?.placement !== undefined ? String(body.placement) : existing.placement,
            body?.imageUrl !== undefined ? String(body.imageUrl) : existing.image_url,
            body?.targetUrl !== undefined
              ? normalizeExternalUrl(String(body.targetUrl))
              : existing.target_url,
            body?.html !== undefined ? String(body.html) : existing.html,
            body?.active !== undefined ? (body.active ? 1 : 0) : existing.active,
            body?.startsAt !== undefined ? (body.startsAt as number | null) : existing.starts_at,
            body?.endsAt !== undefined ? (body.endsAt as number | null) : existing.ends_at,
            Date.now(),
            adId,
          )
          .run()
        return json({ ok: true })
      }
      if (method === 'DELETE') {
        const auth = await requireUser(request, env, 'manage_ads')
        if ('error' in auth) return auth.error
        await env.DB.prepare('DELETE FROM ads WHERE id = ?').bind(adId).run()
        return json({ ok: true })
      }
    }

    // --- Articles ---
    if (path === '/api/articles' && method === 'GET') {
      const status = url.searchParams.get('status')
      const category = url.searchParams.get('category')
      const authorId = url.searchParams.get('authorId')
      const featured = url.searchParams.get('featured')
      const contentType = url.searchParams.get('contentType')
      const q = (url.searchParams.get('q') || '').trim()
      const fields = url.searchParams.get('fields') || 'summary'
      const page = Math.max(1, Number(url.searchParams.get('page') || '1') || 1)
      const rawLimit = url.searchParams.get('limit')
      const staff = await getSessionUser(request, env)
      // A missing public limit used to return every article. Staff can still pass a higher limit.
      const requested = rawLimit !== null ? Math.min(100, Math.max(0, Number(rawLimit) || 0)) : 0
      const limit = !staff && requested === 0 ? 24 : requested
      const clauses: string[] = []
      const binds: unknown[] = []
      if (!staff) {
        clauses.push(`status = 'published'`)
      } else if (status) {
        clauses.push('status = ?')
        binds.push(status)
      }
      if (category) {
        if (category === 'f1-academy') {
          clauses.push(
            `(category = ? OR (category = 'other' AND (LOWER(title) LIKE '%f1 academy%' OR LOWER(slug) LIKE '%f1-academy%')))`,
          )
          binds.push(category)
        } else {
          clauses.push('category = ?')
          binds.push(category)
        }
      }
      if (authorId) {
        const authorRow = await env.DB.prepare('SELECT name FROM authors WHERE id = ?')
          .bind(authorId)
          .first<{ name: string }>()
        const authorName = (authorRow?.name || '').trim()
        if (authorName) {
          const baseName = authorName.replace(/\s*\|\s*.*$/, '').trim() || authorName
          clauses.push(
            `(author_id = ? OR LOWER(TRIM(author)) = LOWER(?) OR LOWER(author) LIKE LOWER(?) || ' |%')`,
          )
          binds.push(authorId, baseName, baseName)
        } else {
          clauses.push('author_id = ?')
          binds.push(authorId)
        }
      }
      const authorNameParam = (url.searchParams.get('authorName') || '').trim()
      if (authorNameParam && !authorId) {
        const baseName = authorNameParam.replace(/\s*\|\s*.*$/, '').trim() || authorNameParam
        clauses.push(
          `(LOWER(TRIM(author)) = LOWER(?) OR LOWER(author) LIKE LOWER(?) || ' |%' OR author_id IN (SELECT id FROM authors WHERE LOWER(TRIM(name)) = LOWER(?) OR LOWER(name) LIKE LOWER(?) || ' |%'))`,
        )
        binds.push(baseName, baseName, baseName, baseName)
      }
      if (contentType === 'news') {
        clauses.push(`content_type = 'news'`)
      } else if (contentType) {
        clauses.push('content_type = ?')
        binds.push(contentType)
      }
      if (featured === 'true') clauses.push('featured = 1')
      if (featured === 'false') clauses.push('featured = 0')
      if (q) {
        const like = `%${q.replace(/[%_]/g, '')}%`
        clauses.push('(title LIKE ? OR excerpt LIKE ? OR author LIKE ? OR tags_json LIKE ?)')
        binds.push(like, like, like, like)
      }
      const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : ''
      // Public headline lists only need one page. Counting the archive reads every published row.
      // Paginated screens pass count=1. Staff lists always count.
      const wantsCount = Boolean(staff) || url.searchParams.get('count') === '1'
      let total = 0
      if (wantsCount) {
        const countRow = await env.DB.prepare(`SELECT COUNT(*) AS total FROM articles${where}`)
          .bind(...binds)
          .first<{ total: number }>()
        total = Number(countRow?.total || 0)
      }

      // Lean list payload by default — full HTML content only when fields=full
      const selectCols =
        fields === 'full'
          ? 'SELECT * FROM articles'
          : `SELECT id, title, slug, excerpt, '' AS content, featured_image, category, content_type,
             tags_json, author, author_id, editor, editor_id, reviewed_by, reviewed_by_id, reviewed_at,
             status, featured, scheduled_at, created_at, updated_at, published_at FROM articles`
      // Published lists sort on the (status, published_at) index so LIMIT stops early.
      // Staff lists still fall back to created_at when a draft has no publish time.
      const orderBy = staff
        ? ' ORDER BY COALESCE(published_at, created_at) DESC'
        : ' ORDER BY published_at DESC'
      let sql = selectCols + where + orderBy
      const listBinds = [...binds]
      if (limit > 0) {
        sql += ' LIMIT ? OFFSET ?'
        listBinds.push(limit, (page - 1) * limit)
      }
      const { results } = await env.DB.prepare(sql)
        .bind(...listBinds)
        .all<ArticleRow>()
      if (!wantsCount) total = (results || []).length

      let counts:
        | {
            all: number
            published: number
            draft: number
            ready_for_review: number
            scheduled: number
          }
        | undefined
      if (staff) {
        const { results: statusRows } = await env.DB.prepare(
          `SELECT status, COUNT(*) AS c FROM articles GROUP BY status`,
        ).all<{ status: string; c: number }>()
        const byStatus = Object.fromEntries((statusRows || []).map((r) => [r.status, Number(r.c)]))
        counts = {
          published: byStatus.published || 0,
          draft: byStatus.draft || 0,
          ready_for_review: byStatus.ready_for_review || 0,
          scheduled: byStatus.scheduled || 0,
          all:
            (byStatus.published || 0) +
            (byStatus.draft || 0) +
            (byStatus.ready_for_review || 0) +
            (byStatus.scheduled || 0),
        }
      }

      return json({
        articles: (results || []).map(mapArticle),
        total,
        page: limit > 0 ? page : 1,
        limit: limit > 0 ? limit : total,
        counts,
      })
    }

    if (path === '/api/articles' && method === 'POST') {
      const auth = await requireUser(request, env, 'edit_own_article')
      if ('error' in auth) return auth.error
      const body = await parseJson<Record<string, unknown>>(request)
      if (!body?.title || !body?.slug) return json({ error: 'Title and slug required' }, { status: 400 })
      const status = String(body.status || 'draft')
      const allowedAuthorStatuses = new Set(['draft', 'ready_for_review'])
      if (
        (status === 'published' || status === 'scheduled') &&
        !can(auth.user.role, 'publish_article')
      ) {
        return json(
          { error: 'Only editors and admins can publish or schedule articles' },
          { status: 403 },
        )
      }
      if (!can(auth.user.role, 'publish_article') && !allowedAuthorStatuses.has(status)) {
        return json({ error: 'Authors can only save drafts or submit for review' }, { status: 403 })
      }
      const articleId = id()
      const now = Date.now()
      let slug: string
      try {
        slug = await claimSlug(env, articleId, String(body.slug), null)
      } catch (err) {
        if (err instanceof SlugRejected) return json({ error: err.message }, { status: 400 })
        throw err
      }
      const content = await cleanStoredContent(env, String(body.content || ''))
      const slackOn = status === 'published' && slackEnabled(env)
      const discordOn = status === 'published' && discordEnabled(env)
      const announce = slackOn || discordOn
      await env.DB.prepare(
        `INSERT INTO articles
         (id, title, slug, excerpt, content, featured_image, category, content_type, tags_json,
          author, author_id, editor, editor_id, reviewed_by, reviewed_by_id, reviewed_at,
          status, featured, scheduled_at, created_at, updated_at, published_at, slack_pending, discord_pending)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          articleId,
          String(body.title),
          slug,
          String(body.excerpt || ''),
          content,
          String(body.featuredImage || ''),
          String(body.category || 'formula-1'),
          String(body.contentType || 'news'),
          JSON.stringify(body.tags || []),
          String(body.author || ''),
          String(body.authorId || ''),
          String(body.editor || ''),
          String(body.editorId || ''),
          String(body.reviewedBy || ''),
          String(body.reviewedById || ''),
          body.reviewedAt ?? null,
          status,
          body.featured ? 1 : 0,
          body.scheduledAt ?? null,
          Number(body.createdAt) || now,
          Number(body.updatedAt) || now,
          body.publishedAt ?? null,
          slackOn ? 1 : 0,
          discordOn ? 1 : 0,
        )
        .run()
      await purgeSitemapCache(env)
      if (announce) {
        const pending = Promise.allSettled([
          announcePending(env, [articleId]),
          announceDiscordPending(env, [articleId]),
        ])
        if (ctx) ctx.waitUntil(pending)
        else await pending
      }
      return json({ id: articleId })
    }

    const articleBySlug = path.match(/^\/api\/articles\/by-slug\/([^/]+)$/)
    if (articleBySlug && method === 'GET') {
      const slug = decodeURIComponent(articleBySlug[1]).toLowerCase()
      const staff = await getSessionUser(request, env)
      const row = await env.DB.prepare(ARTICLE_ROW_BY_SLUG)
        .bind(slug)
        .first<ArticleRow>()
      if (!row) return json({ error: 'Not found' }, { status: 404 })
      if (!staff && row.status !== 'published') return json({ error: 'Not found' }, { status: 404 })
      return json({ article: mapArticle(row) })
    }

    // --- Public likes / comments ---
    const articleEngagement = path.match(/^\/api\/articles\/([^/]+)\/engagement$/)
    if (articleEngagement && method === 'GET') {
      await ensureStatsAdsTables(env)
      const articleId = articleEngagement[1]
      const visitorId = (url.searchParams.get('visitorId') || '').slice(0, 64)
      const article = await env.DB.prepare(`SELECT id, status FROM articles WHERE id = ?`)
        .bind(articleId)
        .first<{ id: string; status: string }>()
      if (!article) return json({ error: 'Not found' }, { status: 404 })
      if (article.status !== 'published') {
        const staff = await getSessionUser(request, env)
        if (!staff) return json({ error: 'Not found' }, { status: 404 })
      }
      const [likesRow, likedRow, comments] = await Promise.all([
        env.DB.prepare(`SELECT COUNT(*) AS count FROM article_likes WHERE article_id = ?`)
          .bind(articleId)
          .first<{ count: number }>(),
        visitorId
          ? env.DB.prepare(
              `SELECT id FROM article_likes WHERE article_id = ? AND visitor_id = ?`,
            )
              .bind(articleId, visitorId)
              .first<{ id: string }>()
          : Promise.resolve(null),
        env.DB.prepare(
          `SELECT * FROM article_comments
           WHERE article_id = ? AND status = 'approved'
           ORDER BY created_at ASC LIMIT 200`,
        )
          .bind(articleId)
          .all<CommentRow>(),
      ])
      return json({
        likes: likesRow?.count || 0,
        liked: Boolean(likedRow),
        comments: (comments.results || []).map((c) => mapComment(c)),
      })
    }

    const articleLike = path.match(/^\/api\/articles\/([^/]+)\/like$/)
    if (articleLike && method === 'POST') {
      await ensureStatsAdsTables(env)
      const articleId = articleLike[1]
      const body = await parseJson<{ visitorId?: string }>(request)
      const visitorId = String(body?.visitorId || '').slice(0, 64)
      if (!visitorId) return json({ error: 'visitorId required' }, { status: 400 })
      const article = await env.DB.prepare(
        `SELECT id FROM articles WHERE id = ? AND status = 'published'`,
      )
        .bind(articleId)
        .first<{ id: string }>()
      if (!article) return json({ error: 'Not found' }, { status: 404 })
      const existing = await env.DB.prepare(
        `SELECT id FROM article_likes WHERE article_id = ? AND visitor_id = ?`,
      )
        .bind(articleId, visitorId)
        .first<{ id: string }>()
      if (existing) {
        await env.DB.prepare(`DELETE FROM article_likes WHERE id = ?`).bind(existing.id).run()
      } else {
        await env.DB.prepare(
          `INSERT INTO article_likes (id, article_id, visitor_id, created_at) VALUES (?, ?, ?, ?)`,
        )
          .bind(id(), articleId, visitorId, Date.now())
          .run()
      }
      const likesRow = await env.DB.prepare(
        `SELECT COUNT(*) AS count FROM article_likes WHERE article_id = ?`,
      )
        .bind(articleId)
        .first<{ count: number }>()
      return json({ likes: likesRow?.count || 0, liked: !existing })
    }

    const articleComments = path.match(/^\/api\/articles\/([^/]+)\/comments$/)
    if (articleComments && method === 'POST') {
      await ensureStatsAdsTables(env)
      const articleId = articleComments[1]
      const body = await parseJson<{
        name?: string
        email?: string
        body?: string
        visitorId?: string
        parentId?: string
      }>(request)
      const authorName = String(body?.name || '')
        .trim()
        .slice(0, 80)
      const authorEmail = String(body?.email || '')
        .trim()
        .toLowerCase()
        .slice(0, 120)
      const commentBody = String(body?.body || '')
        .trim()
        .slice(0, 2000)
      const visitorId = String(body?.visitorId || '').slice(0, 64)
      if (!authorName || authorName.length < 2) {
        return json({ error: 'Name is required' }, { status: 400 })
      }
      if (!authorEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(authorEmail)) {
        return json({ error: 'Valid email is required' }, { status: 400 })
      }
      if (!commentBody || commentBody.length < 3) {
        return json({ error: 'Comment is too short' }, { status: 400 })
      }
      const article = await env.DB.prepare(
        `SELECT id FROM articles WHERE id = ? AND status = 'published'`,
      )
        .bind(articleId)
        .first<{ id: string }>()
      if (!article) return json({ error: 'Not found' }, { status: 404 })

      // Replies are one level deep: replying to a reply joins the same thread.
      let parentId = ''
      const requestedParent = String(body?.parentId || '').slice(0, 64)
      if (requestedParent) {
        const parent = await env.DB.prepare(
          `SELECT id, parent_id FROM article_comments
           WHERE id = ? AND article_id = ? AND status = 'approved'`,
        )
          .bind(requestedParent, articleId)
          .first<{ id: string; parent_id: string | null }>()
        if (!parent) return json({ error: 'The comment you replied to no longer exists' }, { status: 400 })
        parentId = parent.parent_id || parent.id
      }

      const hourAgo = Date.now() - 3_600_000
      const recent = await env.DB.prepare(
        `SELECT COUNT(*) AS count FROM article_comments
         WHERE created_at >= ? AND (visitor_id = ? OR author_email = ?)`,
      )
        .bind(hourAgo, visitorId || '__none__', authorEmail)
        .first<{ count: number }>()
      if ((recent?.count || 0) >= 5) {
        return json({ error: 'Too many comments. Please try again later.' }, { status: 429 })
      }

      const commentId = id()
      const now = Date.now()
      await env.DB.prepare(
        `INSERT INTO article_comments
         (id, article_id, author_name, author_email, body, status, visitor_id, parent_id, created_at, reviewed_at, reviewed_by)
         VALUES (?, ?, ?, ?, ?, 'approved', ?, ?, ?, NULL, '')`,
      )
        .bind(commentId, articleId, authorName, authorEmail, commentBody, visitorId, parentId, now)
        .run()
      return json({
        ok: true,
        comment: {
          id: commentId,
          articleId,
          parentId: parentId || null,
          authorName,
          body: commentBody,
          status: 'approved',
          createdAt: now,
        },
      })
    }

    const articleShare = path.match(/^\/api\/articles\/([^/]+)\/share$/)
    if (articleShare && method === 'POST') {
      await ensureStatsAdsTables(env)
      const articleId = articleShare[1]
      const body = await parseJson<{ channel?: string; visitorId?: string }>(request)
      const channel = String(body?.channel || 'other')
        .trim()
        .toLowerCase()
        .slice(0, 32)
      const visitorId = String(body?.visitorId || '').slice(0, 64)
      const allowed = new Set(['x', 'facebook', 'whatsapp', 'copy', 'other'])
      if (!allowed.has(channel)) return json({ error: 'Invalid channel' }, { status: 400 })
      const article = await env.DB.prepare(
        `SELECT id FROM articles WHERE id = ? AND status = 'published'`,
      )
        .bind(articleId)
        .first<{ id: string }>()
      if (!article) return json({ error: 'Not found' }, { status: 404 })
      await env.DB.prepare(
        `INSERT INTO article_shares (id, article_id, channel, visitor_id, created_at) VALUES (?, ?, ?, ?, ?)`,
      )
        .bind(id(), articleId, channel, visitorId, Date.now())
        .run()
      const sharesRow = await env.DB.prepare(
        `SELECT COUNT(*) AS count FROM article_shares WHERE article_id = ?`,
      )
        .bind(articleId)
        .first<{ count: number }>()
      return json({ shares: sharesRow?.count || 0 })
    }

    const articleMatch = path.match(/^\/api\/articles\/([^/]+)$/)
    if (articleMatch) {
      const articleId = articleMatch[1]
      if (method === 'GET') {
        const staff = await getSessionUser(request, env)
        const row = await env.DB.prepare('SELECT * FROM articles WHERE id = ?')
          .bind(articleId)
          .first<ArticleRow>()
        if (!row) return json({ error: 'Not found' }, { status: 404 })
        if (!staff && row.status !== 'published') return json({ error: 'Not found' }, { status: 404 })
        return json({ article: mapArticle(row) })
      }
      if (method === 'PATCH' || method === 'PUT') {
        const auth = await requireUser(request, env, 'edit_own_article')
        if ('error' in auth) return auth.error
        const body = await parseJson<Record<string, unknown>>(request)
        if (!body) return json({ error: 'Invalid body' }, { status: 400 })
        const existing = await env.DB.prepare('SELECT * FROM articles WHERE id = ?')
          .bind(articleId)
          .first<ArticleRow>()
        if (!existing) return json({ error: 'Not found' }, { status: 404 })
        const nextStatus = body.status !== undefined ? String(body.status) : existing.status
        const statusChanging = nextStatus !== existing.status
        const liveStatuses = new Set(['published', 'scheduled'])
        const publishAction =
          statusChanging && (liveStatuses.has(nextStatus) || liveStatuses.has(existing.status))
        if (publishAction && !can(auth.user.role, 'publish_article')) {
          return json(
            { error: 'Only editors and admins can publish, schedule, or unpublish articles' },
            { status: 403 },
          )
        }
        if (
          statusChanging &&
          !can(auth.user.role, 'publish_article') &&
          !['draft', 'ready_for_review'].includes(nextStatus)
        ) {
          return json({ error: 'Authors can only save drafts or submit for review' }, { status: 403 })
        }

        let editor = body.editor !== undefined ? String(body.editor) : (existing.editor ?? '')
        const editorId =
          body.editorId !== undefined ? String(body.editorId) : (existing.editor_id ?? '')
        let reviewedBy =
          body.reviewedBy !== undefined ? String(body.reviewedBy) : (existing.reviewed_by ?? '')
        let reviewedById =
          body.reviewedById !== undefined
            ? String(body.reviewedById)
            : (existing.reviewed_by_id ?? '')
        let reviewedAt =
          body.reviewedAt !== undefined
            ? (body.reviewedAt as number | null)
            : (existing.reviewed_at ?? null)

        // Completing a review: leaving ready_for_review via publish / schedule / return to draft
        const completingReview =
          existing.status === 'ready_for_review' &&
          nextStatus !== 'ready_for_review' &&
          can(auth.user.role, 'publish_article')
        if (completingReview) {
          const creditName = auth.user.displayName || auth.user.email
          reviewedBy = creditName
          reviewedById = auth.user.id
          reviewedAt = Date.now()
          if (!editor.trim()) {
            editor = creditName
          }
        }

        let nextSlug = existing.slug
        if (body.slug !== undefined) {
          try {
            nextSlug = await claimSlug(env, articleId, String(body.slug), existing.slug)
          } catch (err) {
            if (err instanceof SlugRejected) return json({ error: err.message }, { status: 400 })
            throw err
          }
        }
        const nextContent =
          body.content !== undefined
            ? await cleanStoredContent(env, String(body.content))
            : existing.content
        const next = {
          title: body.title !== undefined ? String(body.title) : existing.title,
          slug: nextSlug,
          excerpt: body.excerpt !== undefined ? String(body.excerpt) : existing.excerpt,
          content: nextContent,
          featured_image:
            body.featuredImage !== undefined ? String(body.featuredImage) : existing.featured_image,
          category: body.category !== undefined ? String(body.category) : existing.category,
          content_type:
            body.contentType !== undefined ? String(body.contentType) : existing.content_type,
          tags_json: body.tags !== undefined ? JSON.stringify(body.tags) : existing.tags_json,
          author: body.author !== undefined ? String(body.author) : existing.author,
          author_id: body.authorId !== undefined ? String(body.authorId) : existing.author_id,
          editor,
          editor_id: editorId,
          reviewed_by: reviewedBy,
          reviewed_by_id: reviewedById,
          reviewed_at: reviewedAt,
          status: nextStatus,
          featured: body.featured !== undefined ? (body.featured ? 1 : 0) : existing.featured,
          scheduled_at:
            body.scheduledAt !== undefined ? (body.scheduledAt as number | null) : existing.scheduled_at,
          published_at:
            body.publishedAt !== undefined ? (body.publishedAt as number | null) : existing.published_at,
          updated_at: Date.now(),
        }
        await env.DB.prepare(
          `UPDATE articles SET title=?, slug=?, excerpt=?, content=?, featured_image=?, category=?,
           content_type=?, tags_json=?, author=?, author_id=?, editor=?, editor_id=?,
           reviewed_by=?, reviewed_by_id=?, reviewed_at=?, status=?, featured=?,
           scheduled_at=?, published_at=?, updated_at=? WHERE id=?`,
        )
          .bind(
            next.title,
            next.slug,
            next.excerpt,
            next.content,
            next.featured_image,
            next.category,
            next.content_type,
            next.tags_json,
            next.author,
            next.author_id,
            next.editor,
            next.editor_id,
            next.reviewed_by,
            next.reviewed_by_id,
            next.reviewed_at,
            next.status,
            next.featured,
            next.scheduled_at,
            next.published_at,
            next.updated_at,
            articleId,
          )
          .run()
        const goingLive =
          existing.status !== 'published' &&
          next.status === 'published' &&
          (slackEnabled(env) || discordEnabled(env))
        if (goingLive) {
          await env.DB.prepare(
            `UPDATE articles SET
               slack_pending = CASE WHEN ? = 1 AND slack_notified_at IS NULL THEN 1 ELSE slack_pending END,
               discord_pending = CASE WHEN ? = 1 AND discord_notified_at IS NULL THEN 1 ELSE discord_pending END
             WHERE id = ? AND status = 'published'`,
          )
            .bind(slackEnabled(env) ? 1 : 0, discordEnabled(env) ? 1 : 0, articleId)
            .run()
          const pending = Promise.allSettled([
            announcePending(env, [articleId]),
            announceDiscordPending(env, [articleId]),
          ])
          if (ctx) ctx.waitUntil(pending)
          else await pending
        }
        await purgeSitemapCache(env)
        return json({ ok: true })
      }
      if (method === 'DELETE') {
        const auth = await requireUser(request, env, 'edit_any_article')
        if ('error' in auth) return auth.error
        await env.DB.batch([
          env.DB.prepare('DELETE FROM article_versions WHERE article_id = ?').bind(articleId),
          env.DB.prepare('DELETE FROM seo_overrides WHERE article_id = ?').bind(articleId),
          env.DB.prepare('DELETE FROM articles WHERE id = ?').bind(articleId),
        ])
        await purgeSitemapCache(env)
        return json({ ok: true })
      }
    }

    const versionsMatch = path.match(/^\/api\/articles\/([^/]+)\/versions$/)
    if (versionsMatch) {
      const articleId = versionsMatch[1]
      if (method === 'GET') {
        const auth = await requireUser(request, env, 'edit_own_article')
        if ('error' in auth) return auth.error
        const { results } = await env.DB.prepare(
          'SELECT content, title, excerpt, edited_by, edited_at FROM article_versions WHERE article_id = ? ORDER BY edited_at DESC',
        )
          .bind(articleId)
          .all<{
            content: string
            title: string
            excerpt: string
            edited_by: string
            edited_at: number
          }>()
        return json({
          versions: (results || []).map((v) => ({
            content: v.content,
            title: v.title,
            excerpt: v.excerpt,
            editedBy: v.edited_by,
            editedAt: v.edited_at,
          })),
        })
      }
      if (method === 'POST') {
        const auth = await requireUser(request, env, 'edit_own_article')
        if ('error' in auth) return auth.error
        const body = await parseJson<{
          content?: string
          title?: string
          excerpt?: string
          editedBy?: string
          editedAt?: number
        }>(request)
        await env.DB.prepare(
          `INSERT INTO article_versions (id, article_id, content, title, excerpt, edited_by, edited_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
          .bind(
            id(),
            articleId,
            body?.content || '',
            body?.title || '',
            body?.excerpt || '',
            body?.editedBy || auth.user.email,
            body?.editedAt || Date.now(),
          )
          .run()
        return json({ ok: true })
      }
    }

    // --- Authors ---
    if (path === '/api/authors' && method === 'GET') {
      const { results } = await env.DB.prepare('SELECT * FROM authors ORDER BY name ASC').all<{
        id: string
        name: string
        bio: string
        avatar: string
        twitter: string
        instagram: string
        linkedin: string
      }>()
      return json({
        authors: (results || []).map((a) => ({
          id: a.id,
          name: a.name,
          bio: a.bio,
          avatar: rewriteMediaUrls(a.avatar),
          twitter: a.twitter,
          instagram: a.instagram,
          linkedin: a.linkedin,
        })),
      })
    }

    if (path === '/api/authors' && method === 'POST') {
      const auth = await requireUser(request, env, 'manage_authors')
      if ('error' in auth) return auth.error
      const body = await parseJson<{
        id?: string
        name?: string
        bio?: string
        avatar?: string
        twitter?: string
        instagram?: string
        linkedin?: string
      }>(request)
      if (!body?.name?.trim()) return json({ error: 'Name required' }, { status: 400 })
      const authorId = body.id || id()
      await env.DB.prepare(
        `INSERT INTO authors (id, name, bio, avatar, twitter, instagram, linkedin)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name=excluded.name, bio=excluded.bio, avatar=excluded.avatar,
           twitter=excluded.twitter, instagram=excluded.instagram, linkedin=excluded.linkedin`,
      )
        .bind(
          authorId,
          body.name.trim(),
          body.bio || '',
          body.avatar || '',
          body.twitter || '',
          body.instagram || '',
          body.linkedin || '',
        )
        .run()
      await purgeSitemapCache(env)
      return json({ id: authorId })
    }

    const authorMatch = path.match(/^\/api\/authors\/([^/]+)$/)
    if (authorMatch && method === 'DELETE') {
      const auth = await requireUser(request, env, 'manage_authors')
      if ('error' in auth) return auth.error
      await env.DB.prepare('DELETE FROM authors WHERE id = ?').bind(authorMatch[1]).run()
      await purgeSitemapCache(env)
      return json({ ok: true })
    }

    // --- Meet the Team page (About) ---
    if (path === '/api/team-page' && method === 'GET') {
      let { results } = await env.DB.prepare(
        'SELECT * FROM team_page_members ORDER BY sort_order ASC, name ASC',
      ).all<TeamPageMemberRow>()

      // First visit: seed from staff logins, enriched with matching Author profiles
      if (!(results || []).length) {
        const [{ results: staff }, { results: authors }] = await Promise.all([
          env.DB.prepare(
            `SELECT id, email, display_name, role FROM users
             WHERE role IN ('admin', 'editor', 'seo', 'author')
             ORDER BY display_name ASC, email ASC`,
          ).all<{ id: string; email: string; display_name: string; role: string }>(),
          env.DB.prepare('SELECT * FROM authors ORDER BY name ASC').all<{
            id: string
            name: string
            bio: string
            avatar: string
            twitter: string
            instagram: string
            linkedin: string
          }>(),
        ])
        const authorsByName = new Map(
          (authors || []).map((a) => [normalizeTeamPersonName(a.name || ''), a]),
        )
        const now = Date.now()
        const seedRows =
          (staff || []).length > 0
            ? (staff || []).map((u, index) => {
                const display = (u.display_name || u.email.split('@')[0] || u.email).trim()
                const author = authorsByName.get(normalizeTeamPersonName(display))
                return env.DB.prepare(
                  `INSERT INTO team_page_members
                   (id, author_id, user_id, name, role_title, bio, avatar, twitter, instagram, linkedin, sort_order, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                ).bind(
                  id(),
                  author?.id || '',
                  u.id,
                  author?.name || display,
                  '',
                  author?.bio || '',
                  author?.avatar || '',
                  author?.twitter || '',
                  author?.instagram || '',
                  author?.linkedin || '',
                  index,
                  now,
                  now,
                )
              })
            : (authors || []).map((a, index) =>
                env.DB.prepare(
                  `INSERT INTO team_page_members
                   (id, author_id, user_id, name, role_title, bio, avatar, twitter, instagram, linkedin, sort_order, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                ).bind(
                  id(),
                  a.id,
                  '',
                  a.name,
                  '',
                  a.bio || '',
                  a.avatar || '',
                  a.twitter || '',
                  a.instagram || '',
                  a.linkedin || '',
                  index,
                  now,
                  now,
                ),
              )
        if (seedRows.length) {
          await env.DB.batch(seedRows)
          ;({ results } = await env.DB.prepare(
            'SELECT * FROM team_page_members ORDER BY sort_order ASC, name ASC',
          ).all<TeamPageMemberRow>())
        }
      }

      const articleCounts = await articleCountsByAuthor(env)
      return json({
        members: (results || []).map((row) =>
          mapTeamPageMember(row, teamMemberArticleCount(row, articleCounts)),
        ),
      })
    }

    if (path === '/api/team-page' && method === 'PUT') {
      const auth = await requireUser(request, env, 'manage_authors')
      if ('error' in auth) return auth.error
      const body = await parseJson<{
        members?: Array<{
          id?: string
          authorId?: string
          userId?: string
          name?: string
          roleTitle?: string
          bio?: string
          avatar?: string
          twitter?: string
          instagram?: string
          linkedin?: string
        }>
      }>(request)
      const members = Array.isArray(body?.members) ? body.members : null
      if (!members) return json({ error: 'members array required' }, { status: 400 })
      for (const m of members) {
        if (!m?.name?.trim()) return json({ error: 'Each member needs a name' }, { status: 400 })
      }
      const now = Date.now()
      const stmts = [
        env.DB.prepare('DELETE FROM team_page_members'),
        ...members.map((m, index) =>
          env.DB.prepare(
            `INSERT INTO team_page_members
             (id, author_id, user_id, name, role_title, bio, avatar, twitter, instagram, linkedin, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).bind(
            m.id || id(),
            String(m.authorId || ''),
            String(m.userId || ''),
            String(m.name).trim(),
            publicTeamRoleTitle(String(m.roleTitle || '')),
            String(m.bio || ''),
            String(m.avatar || ''),
            String(m.twitter || ''),
            String(m.instagram || ''),
            String(m.linkedin || ''),
            index,
            now,
            now,
          ),
        ),
      ]
      await env.DB.batch(stmts)
      const { results } = await env.DB.prepare(
        'SELECT * FROM team_page_members ORDER BY sort_order ASC, name ASC',
      ).all<TeamPageMemberRow>()
      await purgeSitemapCache(env)
      return json({ members: (results || []).map(mapTeamPageMember) })
    }

    if (path === '/api/team-page/import-authors' && method === 'POST') {
      const auth = await requireUser(request, env, 'manage_authors')
      if ('error' in auth) return auth.error
      const body = await parseJson<{ authorIds?: string[] }>(request)
      const authorIds = Array.isArray(body?.authorIds) ? body.authorIds.filter(Boolean) : []
      const authors =
        authorIds.length > 0
          ? (
              await env.DB.prepare(
                `SELECT * FROM authors WHERE id IN (${authorIds.map(() => '?').join(',')})`,
              )
                .bind(...authorIds)
                .all<{
                  id: string
                  name: string
                  bio: string
                  avatar: string
                  twitter: string
                  instagram: string
                  linkedin: string
                }>()
            ).results || []
          : (
              await env.DB.prepare('SELECT * FROM authors ORDER BY name ASC').all<{
                id: string
                name: string
                bio: string
                avatar: string
                twitter: string
                instagram: string
                linkedin: string
              }>()
            ).results || []

      const existing = await env.DB.prepare(
        'SELECT author_id, user_id, name, sort_order FROM team_page_members',
      ).all<{
        author_id: string
        user_id: string
        name: string
        sort_order: number
      }>()
      const alreadyAuthors = new Set(
        (existing.results || []).map((r) => r.author_id).filter((aid) => aid && aid.length > 0),
      )
      const alreadyNames = new Set(
        (existing.results || [])
          .map((r) => normalizeTeamPersonName(r.name || ''))
          .filter(Boolean),
      )
      let nextOrder =
        (existing.results || []).reduce((max, r) => Math.max(max, r.sort_order ?? 0), -1) + 1
      const now = Date.now()
      const inserts = authors
        .filter((a) => {
          if (alreadyAuthors.has(a.id)) return false
          const key = normalizeTeamPersonName(a.name || '')
          // Skip if this person is already listed (e.g. imported as staff)
          if (key && alreadyNames.has(key)) return false
          return true
        })
        .map((a) => {
          const order = nextOrder++
          const key = normalizeTeamPersonName(a.name || '')
          if (key) alreadyNames.add(key)
          return env.DB.prepare(
            `INSERT INTO team_page_members
             (id, author_id, user_id, name, role_title, bio, avatar, twitter, instagram, linkedin, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).bind(
            id(),
            a.id,
            '',
            a.name,
            'Writer',
            a.bio || '',
            a.avatar || '',
            a.twitter || '',
            a.instagram || '',
            a.linkedin || '',
            order,
            now,
            now,
          )
        })
      if (inserts.length) await env.DB.batch(inserts)
      const { results } = await env.DB.prepare(
        'SELECT * FROM team_page_members ORDER BY sort_order ASC, name ASC',
      ).all<TeamPageMemberRow>()
      return json({
        members: (results || []).map(mapTeamPageMember),
        imported: inserts.length,
      })
    }

    if (path === '/api/team-page/import-staff' && method === 'POST') {
      const auth = await requireUser(request, env, 'manage_authors')
      if ('error' in auth) return auth.error
      const body = await parseJson<{ userIds?: string[] }>(request)
      const userIds = Array.isArray(body?.userIds) ? body.userIds.filter(Boolean) : []
      const staff =
        userIds.length > 0
          ? (
              await env.DB.prepare(
                `SELECT id, email, display_name, role FROM users WHERE id IN (${userIds.map(() => '?').join(',')})`,
              )
                .bind(...userIds)
                .all<{ id: string; email: string; display_name: string; role: string }>()
            ).results || []
          : (
              await env.DB.prepare(
                `SELECT id, email, display_name, role FROM users
                 WHERE role IN ('admin', 'editor', 'seo', 'author')
                 ORDER BY display_name ASC, email ASC`,
              ).all<{ id: string; email: string; display_name: string; role: string }>()
            ).results || []

      const [{ results: authors }, existing] = await Promise.all([
        env.DB.prepare('SELECT * FROM authors').all<{
          id: string
          name: string
          bio: string
          avatar: string
          twitter: string
          instagram: string
          linkedin: string
        }>(),
        env.DB.prepare(
          'SELECT id, author_id, user_id, name, sort_order FROM team_page_members',
        ).all<{
          id: string
          author_id: string
          user_id: string
          name: string
          sort_order: number
        }>(),
      ])
      const authorsByName = new Map(
        (authors || []).map((a) => [normalizeTeamPersonName(a.name || ''), a]),
      )
      const alreadyUsers = new Set(
        (existing.results || []).map((r) => r.user_id).filter((uid) => uid && uid.length > 0),
      )
      const existingByName = new Map(
        (existing.results || [])
          .map((r) => [normalizeTeamPersonName(r.name || ''), r] as const)
          .filter(([key]) => Boolean(key)),
      )
      let nextOrder =
        (existing.results || []).reduce((max, r) => Math.max(max, r.sort_order ?? 0), -1) + 1
      const now = Date.now()
      const stmts: D1PreparedStatement[] = []
      let imported = 0
      let linked = 0

      for (const u of staff || []) {
        if (alreadyUsers.has(u.id)) continue
        const display = (u.display_name || u.email.split('@')[0] || u.email).trim()
        const key = normalizeTeamPersonName(display)
        const author = key ? authorsByName.get(key) : undefined
        const existingMember = key ? existingByName.get(key) : undefined

        if (existingMember) {
          // Same person already listed (usually from Authors) — attach staff login + role
          stmts.push(
            env.DB.prepare(
              `UPDATE team_page_members SET
                 user_id = ?,
                 role_title = CASE
                   WHEN LOWER(TRIM(role_title)) IN ('admin', 'editor', 'seo', 'author') THEN ''
                   ELSE role_title
                 END,
                 author_id = CASE WHEN author_id = '' THEN ? ELSE author_id END,
                 bio = CASE WHEN bio = '' THEN ? ELSE bio END,
                 avatar = CASE WHEN avatar = '' THEN ? ELSE avatar END,
                 twitter = CASE WHEN twitter = '' THEN ? ELSE twitter END,
                 instagram = CASE WHEN instagram = '' THEN ? ELSE instagram END,
                 linkedin = CASE WHEN linkedin = '' THEN ? ELSE linkedin END,
                 updated_at = ?
               WHERE id = ?`,
            ).bind(
              u.id,
              author?.id || '',
              author?.bio || '',
              author?.avatar || '',
              author?.twitter || '',
              author?.instagram || '',
              author?.linkedin || '',
              now,
              existingMember.id,
            ),
          )
          alreadyUsers.add(u.id)
          linked += 1
          continue
        }

        const order = nextOrder++
        if (key) existingByName.set(key, { id: 'pending', author_id: '', user_id: u.id, name: display, sort_order: order })
        alreadyUsers.add(u.id)
        stmts.push(
          env.DB.prepare(
            `INSERT INTO team_page_members
             (id, author_id, user_id, name, role_title, bio, avatar, twitter, instagram, linkedin, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).bind(
            id(),
            author?.id || '',
            u.id,
            author?.name || display,
            '',
            author?.bio || '',
            author?.avatar || '',
            author?.twitter || '',
            author?.instagram || '',
            author?.linkedin || '',
            order,
            now,
            now,
          ),
        )
        imported += 1
      }

      if (stmts.length) await env.DB.batch(stmts)
      const { results } = await env.DB.prepare(
        'SELECT * FROM team_page_members ORDER BY sort_order ASC, name ASC',
      ).all<TeamPageMemberRow>()
      return json({
        members: (results || []).map(mapTeamPageMember),
        imported,
        linked,
      })
    }

    if (path === '/api/team-page/staff-candidates' && method === 'GET') {
      const auth = await requireUser(request, env, 'manage_authors')
      if ('error' in auth) return auth.error
      const { results: staff } = await env.DB.prepare(
        `SELECT id, email, display_name, role FROM users
         WHERE role IN ('admin', 'editor', 'seo', 'author')
         ORDER BY display_name ASC, email ASC`,
      ).all<{ id: string; email: string; display_name: string; role: string }>()
      const existing = await env.DB.prepare(
        'SELECT user_id, name FROM team_page_members',
      ).all<{ user_id: string; name: string }>()
      const alreadyUsers = new Set(
        (existing.results || []).map((r) => r.user_id).filter((uid) => uid && uid.length > 0),
      )
      const alreadyNames = new Set(
        (existing.results || [])
          .map((r) => normalizeTeamPersonName(r.name || ''))
          .filter(Boolean),
      )
      return json({
        users: (staff || [])
          .filter((u) => {
            if (alreadyUsers.has(u.id)) return false
            const key = normalizeTeamPersonName(u.display_name || u.email.split('@')[0] || '')
            if (key && alreadyNames.has(key)) return false
            return true
          })
          .map((u) => ({
            uid: u.id,
            email: u.email,
            displayName: u.display_name || u.email.split('@')[0] || u.email,
            role: u.role,
          })),
      })
    }

    if (path.match(/^\/api\/team-page\/([^/]+)$/) && method === 'GET') {
      const memberId = path.split('/').pop() || ''
      const row = await env.DB.prepare('SELECT * FROM team_page_members WHERE id = ?')
        .bind(memberId)
        .first<TeamPageMemberRow>()
      if (!row) return json({ error: 'Not found' }, { status: 404 })
      const articleCounts = await articleCountsByAuthor(env)
      return json({
        member: mapTeamPageMember(row, teamMemberArticleCount(row, articleCounts)),
      })
    }

    // --- Games (the three built-in games, plus Flag Sprint questions and the fan poll) ---
    if (path === '/api/games' && (method === 'GET' || method === 'PUT')) {
      await env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS games_content (
          id TEXT PRIMARY KEY,
          data_json TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        )`,
      ).run()
      if (method === 'PUT') {
        const auth = await requireUser(request, env, 'manage_quizzes')
        if ('error' in auth) return auth.error
        const body = await parseJson<unknown>(request)
        const content = sanitizeGamesContent(body)
        const now = Date.now()
        await env.DB.prepare(
          `INSERT INTO games_content (id, data_json, updated_at) VALUES ('live', ?, ?)
           ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`,
        )
          .bind(JSON.stringify(content), now)
          .run()
        return json({ content, updatedAt: now })
      }
      const row = await env.DB.prepare(
        `SELECT data_json, updated_at FROM games_content WHERE id = 'live'`,
      ).first<{ data_json: string; updated_at: number }>()
      const content = row ? sanitizeGamesContent(parseJsonValue(row.data_json, null)) : sanitizeGamesContent(null)
      return json({ content, updatedAt: row?.updated_at ?? null })
    }

    // --- Quizzes ---
    if (path === '/api/quizzes' && method === 'GET') {
      const status = url.searchParams.get('status')
      const staff = await getSessionUser(request, env)
      let sql = 'SELECT * FROM quizzes'
      const binds: unknown[] = []
      if (!staff) {
        sql += ` WHERE status = 'published'`
      } else if (status) {
        sql += ' WHERE status = ?'
        binds.push(status)
      }
      sql += ' ORDER BY updated_at DESC'
      const { results } = await env.DB.prepare(sql)
        .bind(...binds)
        .all<{
          id: string
          title: string
          slug: string
          description: string
          category: string
          featured_image: string
          questions_json: string
          status: string
          created_at: number
          updated_at: number
        }>()
      return json({
        quizzes: (results || []).map((q) => ({
          id: q.id,
          title: q.title,
          slug: q.slug,
          description: q.description,
          category: q.category,
          featuredImage: rewriteMediaUrls(q.featured_image),
          questions: parseJsonValue(q.questions_json, []),
          status: q.status,
          createdAt: q.created_at,
          updatedAt: q.updated_at,
        })),
      })
    }

    if (path === '/api/quizzes' && method === 'POST') {
      const auth = await requireUser(request, env, 'manage_quizzes')
      if ('error' in auth) return auth.error
      const body = await parseJson<Record<string, unknown>>(request)
      if (!body?.title || !body?.slug) return json({ error: 'Title and slug required' }, { status: 400 })
      if (body.questions !== undefined) {
        const questionError = validateQuizQuestions(body.questions)
        if (questionError) return json({ error: questionError }, { status: 400 })
      }
      const quizId = id()
      const now = Date.now()
      await env.DB.prepare(
        `INSERT INTO quizzes
         (id, title, slug, description, category, featured_image, questions_json, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          quizId,
          String(body.title),
          String(body.slug),
          String(body.description || ''),
          String(body.category || 'formula-1'),
          String(body.featuredImage || ''),
          JSON.stringify(body.questions || []),
          String(body.status || 'draft'),
          Number(body.createdAt) || now,
          Number(body.updatedAt) || now,
        )
        .run()
      await purgeSitemapCache(env)
      return json({ id: quizId })
    }

    const quizBySlug = path.match(/^\/api\/quizzes\/by-slug\/([^/]+)$/)
    if (quizBySlug && method === 'GET') {
      const slug = decodeURIComponent(quizBySlug[1])
      const staff = await getSessionUser(request, env)
      const q = await env.DB.prepare('SELECT * FROM quizzes WHERE slug = ?')
        .bind(slug)
        .first<{
          id: string
          title: string
          slug: string
          description: string
          category: string
          featured_image: string
          questions_json: string
          status: string
          created_at: number
          updated_at: number
        }>()
      if (!q || (!staff && q.status !== 'published')) return json({ error: 'Not found' }, { status: 404 })
      return json({
        quiz: {
          id: q.id,
          title: q.title,
          slug: q.slug,
          description: q.description,
          category: q.category,
          featuredImage: rewriteMediaUrls(q.featured_image),
          questions: parseJsonValue(q.questions_json, []),
          status: q.status,
          createdAt: q.created_at,
          updatedAt: q.updated_at,
        },
      })
    }

    const quizMatch = path.match(/^\/api\/quizzes\/([^/]+)$/)
    if (quizMatch) {
      const quizId = quizMatch[1]
      if (method === 'GET') {
        const staff = await getSessionUser(request, env)
        const q = await env.DB.prepare('SELECT * FROM quizzes WHERE id = ?')
          .bind(quizId)
          .first<{
            id: string
            title: string
            slug: string
            description: string
            category: string
            featured_image: string
            questions_json: string
            status: string
            created_at: number
            updated_at: number
          }>()
        if (!q || (!staff && q.status !== 'published')) return json({ error: 'Not found' }, { status: 404 })
        return json({
          quiz: {
            id: q.id,
            title: q.title,
            slug: q.slug,
            description: q.description,
            category: q.category,
            featuredImage: rewriteMediaUrls(q.featured_image),
            questions: parseJsonValue(q.questions_json, []),
            status: q.status,
            createdAt: q.created_at,
            updatedAt: q.updated_at,
          },
        })
      }
      if (method === 'PATCH') {
        const auth = await requireUser(request, env, 'manage_quizzes')
        if ('error' in auth) return auth.error
        const body = await parseJson<Record<string, unknown>>(request)
        const existing = await env.DB.prepare('SELECT * FROM quizzes WHERE id = ?').bind(quizId).first<{
          title: string
          slug: string
          description: string
          category: string
          featured_image: string
          questions_json: string
          status: string
          created_at: number
        }>()
        if (!existing) return json({ error: 'Not found' }, { status: 404 })
        if (body?.questions !== undefined) {
          const questionError = validateQuizQuestions(body.questions)
          if (questionError) return json({ error: questionError }, { status: 400 })
        }
        await env.DB.prepare(
          `UPDATE quizzes SET title=?, slug=?, description=?, category=?, featured_image=?,
           questions_json=?, status=?, updated_at=? WHERE id=?`,
        )
          .bind(
            body?.title !== undefined ? String(body.title) : existing.title,
            body?.slug !== undefined ? String(body.slug) : existing.slug,
            body?.description !== undefined ? String(body.description) : existing.description,
            body?.category !== undefined ? String(body.category) : existing.category,
            body?.featuredImage !== undefined ? String(body.featuredImage) : existing.featured_image,
            body?.questions !== undefined ? JSON.stringify(body.questions) : existing.questions_json,
            body?.status !== undefined ? String(body.status) : existing.status,
            Date.now(),
            quizId,
          )
          .run()
        await purgeSitemapCache(env)
        return json({ ok: true })
      }
      if (method === 'DELETE') {
        const auth = await requireUser(request, env, 'manage_quizzes')
        if ('error' in auth) return auth.error
        await env.DB.prepare('DELETE FROM quizzes WHERE id = ?').bind(quizId).run()
        await purgeSitemapCache(env)
        return json({ ok: true })
      }
    }

    // --- Media ---
    if (path === '/api/media' && method === 'GET') {
      const auth = await requireUser(request, env, 'manage_media')
      if ('error' in auth) return auth.error
      const q = (url.searchParams.get('q') || '').trim()
      const page = Math.max(1, Number(url.searchParams.get('page') || '1') || 1)
      const rawLimit = url.searchParams.get('limit')
      const limit = rawLimit !== null ? Math.min(100, Math.max(0, Number(rawLimit) || 0)) : 0
      const clauses: string[] = []
      const binds: unknown[] = []
      if (q) {
        const like = `%${q.replace(/[%_]/g, '')}%`
        clauses.push('(name LIKE ? OR alt LIKE ? OR tags_json LIKE ?)')
        binds.push(like, like, like)
      }
      const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : ''
      const countRow = await env.DB.prepare(`SELECT COUNT(*) AS total FROM media${where}`)
        .bind(...binds)
        .first<{ total: number }>()
      const total = Number(countRow?.total || 0)
      let sql = `SELECT * FROM media${where} ORDER BY created_at DESC`
      const listBinds = [...binds]
      if (limit > 0) {
        sql += ' LIMIT ? OFFSET ?'
        listBinds.push(limit, (page - 1) * limit)
      }
      const { results } = await env.DB.prepare(sql)
        .bind(...listBinds)
        .all<{
          id: string
          url: string
          name: string
          alt: string
          tags_json: string
          created_at: number
          updated_at: number
          created_by: string
        }>()
      return json({
        assets: (results || []).map((a) => ({
          id: a.id,
          url: rewriteMediaUrls(a.url),
          name: a.name,
          alt: a.alt,
          tags: parseJsonArray(a.tags_json),
          createdAt: a.created_at,
          updatedAt: a.updated_at,
          createdBy: a.created_by,
        })),
        total,
        page: limit > 0 ? page : 1,
        limit: limit > 0 ? limit : total,
      })
    }

    if (path === '/api/media' && method === 'POST') {
      const auth = await requireUser(request, env, 'manage_media')
      if ('error' in auth) return auth.error
      const body = await parseJson<{
        url?: string
        name?: string
        alt?: string
        tags?: string[]
        createdBy?: string
      }>(request)
      if (!body?.url) return json({ error: 'URL required' }, { status: 400 })
      const existing = await env.DB.prepare('SELECT * FROM media WHERE url = ?')
        .bind(body.url)
        .first<{
          id: string
          url: string
          name: string
          alt: string
          tags_json: string
          created_at: number
          updated_at: number
          created_by: string
        }>()
      if (existing) {
        return json({
          asset: {
            id: existing.id,
            url: rewriteMediaUrls(existing.url),
            name: existing.name,
            alt: existing.alt,
            tags: parseJsonArray(existing.tags_json),
            createdAt: existing.created_at,
            updatedAt: existing.updated_at,
            createdBy: existing.created_by,
          },
        })
      }
      const assetId = id()
      const now = Date.now()
      await env.DB.prepare(
        `INSERT INTO media (id, url, name, alt, tags_json, created_at, updated_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          assetId,
          body.url,
          body.name || 'Untitled',
          body.alt || '',
          JSON.stringify(body.tags || []),
          now,
          now,
          body.createdBy || auth.user.id,
        )
        .run()
      return json({
        asset: {
          id: assetId,
          url: rewriteMediaUrls(body.url),
          name: body.name || 'Untitled',
          alt: body.alt || '',
          tags: body.tags || [],
          createdAt: now,
          updatedAt: now,
          createdBy: body.createdBy || auth.user.id,
        },
      })
    }

    const mediaMatch = path.match(/^\/api\/media\/([^/]+)$/)
    if (mediaMatch) {
      const mediaId = mediaMatch[1]
      if (method === 'PATCH') {
        const auth = await requireUser(request, env, 'manage_media')
        if ('error' in auth) return auth.error
        const body = await parseJson<{ name?: string; alt?: string; tags?: string[]; url?: string }>(
          request,
        )
        const existing = await env.DB.prepare('SELECT * FROM media WHERE id = ?').bind(mediaId).first<{
          name: string
          alt: string
          tags_json: string
          url: string
        }>()
        if (!existing) return json({ error: 'Not found' }, { status: 404 })
        await env.DB.prepare(
          'UPDATE media SET name=?, alt=?, tags_json=?, url=?, updated_at=? WHERE id=?',
        )
          .bind(
            body?.name !== undefined ? body.name : existing.name,
            body?.alt !== undefined ? body.alt : existing.alt,
            body?.tags !== undefined ? JSON.stringify(body.tags) : existing.tags_json,
            body?.url !== undefined ? body.url : existing.url,
            Date.now(),
            mediaId,
          )
          .run()
        return json({ ok: true })
      }
      if (method === 'DELETE') {
        const auth = await requireUser(request, env, 'manage_media')
        if ('error' in auth) return auth.error
        await env.DB.prepare('DELETE FROM media WHERE id = ?').bind(mediaId).run()
        return json({ ok: true })
      }
    }

    // --- Newsletters ---
    if (path === '/api/newsletter-templates' && method === 'GET') {
      const auth = await requireUser(request, env, 'manage_newsletter')
      if ('error' in auth) return auth.error
      const { results } = await env.DB.prepare(
        'SELECT * FROM newsletter_templates ORDER BY updated_at DESC',
      ).all<{
        id: string
        name: string
        description: string
        subject: string
        preview_text: string
        content: string
        created_at: number
        updated_at: number
        created_by: string
      }>()
      return json({
        templates: (results || []).map((t) => ({
          id: t.id,
          name: t.name,
          description: t.description,
          subject: t.subject,
          previewText: t.preview_text,
          html: rewriteMediaUrls(t.content),
          createdAt: t.created_at,
          updatedAt: t.updated_at,
          createdBy: t.created_by,
          custom: true as const,
        })),
      })
    }

    if (path === '/api/newsletter-templates' && method === 'POST') {
      const auth = await requireUser(request, env, 'manage_newsletter')
      if ('error' in auth) return auth.error
      const body = await parseJson<{
        name?: string
        description?: string
        subject?: string
        previewText?: string
        html?: string
        content?: string
      }>(request)
      const name = body?.name?.trim() || ''
      if (!name) return json({ error: 'Template name required' }, { status: 400 })
      const content = String(body?.html ?? body?.content ?? '')
      const templateId = id()
      const now = Date.now()
      await env.DB.prepare(
        `INSERT INTO newsletter_templates
         (id, name, description, subject, preview_text, content, created_at, updated_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          templateId,
          name,
          body?.description?.trim() || '',
          body?.subject?.trim() || '',
          body?.previewText?.trim() || '',
          content,
          now,
          now,
          auth.user.id,
        )
        .run()
      return json({ id: templateId })
    }

    const templateMatch = path.match(/^\/api\/newsletter-templates\/([^/]+)$/)
    if (templateMatch) {
      const templateId = templateMatch[1]
      if (method === 'PATCH') {
        const auth = await requireUser(request, env, 'manage_newsletter')
        if ('error' in auth) return auth.error
        const existing = await env.DB.prepare('SELECT * FROM newsletter_templates WHERE id = ?')
          .bind(templateId)
          .first<{ id: string }>()
        if (!existing) return json({ error: 'Not found' }, { status: 404 })
        const body = await parseJson<{
          name?: string
          description?: string
          subject?: string
          previewText?: string
          html?: string
          content?: string
        }>(request)
        const name = body?.name?.trim()
        if (name !== undefined && !name) return json({ error: 'Template name required' }, { status: 400 })
        await env.DB.prepare(
          `UPDATE newsletter_templates SET
            name = COALESCE(?, name),
            description = COALESCE(?, description),
            subject = COALESCE(?, subject),
            preview_text = COALESCE(?, preview_text),
            content = COALESCE(?, content),
            updated_at = ?
           WHERE id = ?`,
        )
          .bind(
            name ?? null,
            body?.description !== undefined ? body.description.trim() : null,
            body?.subject !== undefined ? body.subject.trim() : null,
            body?.previewText !== undefined ? body.previewText.trim() : null,
            body?.html !== undefined ? body.html : body?.content !== undefined ? body.content : null,
            Date.now(),
            templateId,
          )
          .run()
        return json({ ok: true })
      }
      if (method === 'DELETE') {
        const auth = await requireUser(request, env, 'manage_newsletter')
        if ('error' in auth) return auth.error
        await env.DB.prepare('DELETE FROM newsletter_templates WHERE id = ?').bind(templateId).run()
        return json({ ok: true })
      }
    }

    if (path === '/api/newsletters' && method === 'GET') {
      const auth = await requireUser(request, env, 'manage_newsletter')
      if ('error' in auth) return auth.error
      const { results } = await env.DB.prepare('SELECT * FROM newsletters ORDER BY updated_at DESC').all<{
        id: string
        subject: string
        preview_text: string
        content: string
        edition: string
        status: string
        recipient_count: number
        created_at: number
        updated_at: number
        sent_at: number | null
        created_by: string
      }>()
      return json({
        newsletters: (results || []).map((n) => ({
          id: n.id,
          subject: n.subject,
          previewText: n.preview_text,
          content: n.content,
          edition: n.edition,
          status: n.status,
          recipientCount: n.recipient_count,
          createdAt: n.created_at,
          updatedAt: n.updated_at,
          sentAt: n.sent_at,
          createdBy: n.created_by,
        })),
      })
    }

    if (path === '/api/newsletters' && method === 'POST') {
      const auth = await requireUser(request, env, 'manage_newsletter')
      if ('error' in auth) return auth.error
      const body = await parseJson<Record<string, unknown>>(request)
      const newsletterId = id()
      const now = Date.now()
      await env.DB.prepare(
        `INSERT INTO newsletters
         (id, subject, preview_text, content, edition, status, recipient_count, created_at, updated_at, sent_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          newsletterId,
          String(body?.subject || 'Untitled newsletter'),
          String(body?.previewText || ''),
          String(body?.content || ''),
          'all',
          String(body?.status || 'draft'),
          Number(body?.recipientCount) || 0,
          Number(body?.createdAt) || now,
          Number(body?.updatedAt) || now,
          body?.sentAt ?? null,
          String(body?.createdBy || auth.user.id),
        )
        .run()
      return json({ id: newsletterId })
    }

    if (path === '/api/newsletter-subscribers' && method === 'GET') {
      const auth = await requireUser(request, env, 'manage_newsletter')
      if ('error' in auth) return auth.error
      const page = Math.max(1, Number(url.searchParams.get('page') || '1') || 1)
      const rawLimit = url.searchParams.get('limit')
      const limit = rawLimit !== null ? Math.min(200, Math.max(0, Number(rawLimit) || 0)) : 0
      const countRow = await env.DB.prepare(
        'SELECT COUNT(*) AS total FROM newsletter_subscribers',
      ).first<{ total: number }>()
      const total = Number(countRow?.total || 0)
      let sql = 'SELECT * FROM newsletter_subscribers ORDER BY created_at DESC'
      const binds: unknown[] = []
      if (limit > 0) {
        sql += ' LIMIT ? OFFSET ?'
        binds.push(limit, (page - 1) * limit)
      }
      const { results } = await env.DB.prepare(sql)
        .bind(...binds)
        .all<{
          id: string
          email: string
          source: string
          edition: string
          status: string
          created_at: number
        }>()
      return json({
        subscribers: (results || []).map((s) => ({
          id: s.id,
          email: s.email,
          source: s.source,
          edition: s.edition,
          status: s.status,
          createdAt: s.created_at,
        })),
        total,
        page: limit > 0 ? page : 1,
        limit: limit > 0 ? limit : total,
      })
    }

    const newsletterMatch = path.match(/^\/api\/newsletters\/([^/]+)$/)
    if (newsletterMatch) {
      const newsletterId = newsletterMatch[1]
      if (method === 'GET') {
        const auth = await requireUser(request, env, 'manage_newsletter')
        if ('error' in auth) return auth.error
        const n = await env.DB.prepare('SELECT * FROM newsletters WHERE id = ?')
          .bind(newsletterId)
          .first<{
            id: string
            subject: string
            preview_text: string
            content: string
            edition: string
            status: string
            recipient_count: number
            created_at: number
            updated_at: number
            sent_at: number | null
            created_by: string
          }>()
        if (!n) return json({ error: 'Not found' }, { status: 404 })
        return json({
          newsletter: {
            id: n.id,
            subject: n.subject,
            previewText: n.preview_text,
            content: n.content,
            edition: n.edition,
            status: n.status,
            recipientCount: n.recipient_count,
            createdAt: n.created_at,
            updatedAt: n.updated_at,
            sentAt: n.sent_at,
            createdBy: n.created_by,
          },
        })
      }
      if (method === 'PATCH') {
        const auth = await requireUser(request, env, 'manage_newsletter')
        if ('error' in auth) return auth.error
        const body = await parseJson<Record<string, unknown>>(request)
        const existing = await env.DB.prepare('SELECT * FROM newsletters WHERE id = ?')
          .bind(newsletterId)
          .first<{
            subject: string
            preview_text: string
            content: string
            edition: string
            status: string
            recipient_count: number
            sent_at: number | null
          }>()
        if (!existing) return json({ error: 'Not found' }, { status: 404 })
        const keepSent = existing.status === 'sent'
        await env.DB.prepare(
          `UPDATE newsletters SET subject=?, preview_text=?, content=?, edition=?, status=?,
           recipient_count=?, sent_at=?, updated_at=? WHERE id=?`,
        )
          .bind(
            body?.subject !== undefined ? String(body.subject) : existing.subject,
            body?.previewText !== undefined ? String(body.previewText) : existing.preview_text,
            body?.content !== undefined ? String(body.content) : existing.content,
            'all',
            keepSent ? 'sent' : body?.status !== undefined ? String(body.status) : existing.status,
            keepSent && body?.status === 'draft'
              ? existing.recipient_count
              : body?.recipientCount !== undefined
                ? Number(body.recipientCount)
                : existing.recipient_count,
            keepSent
              ? existing.sent_at
              : body?.sentAt !== undefined
                ? (body.sentAt as number | null)
                : existing.sent_at,
            Date.now(),
            newsletterId,
          )
          .run()
        return json({ ok: true })
      }
      if (method === 'DELETE') {
        const auth = await requireUser(request, env, 'manage_newsletter')
        if ('error' in auth) return auth.error
        await env.DB.prepare('DELETE FROM newsletters WHERE id = ?').bind(newsletterId).run()
        return json({ ok: true })
      }
    }

    // --- Users / invites ---
    if (path === '/api/users' && method === 'GET') {
      const auth = await requireUser(request, env, 'manage_users')
      if ('error' in auth) return auth.error
      const { results } = await env.DB.prepare(
        'SELECT id, email, display_name, role, created_at FROM users ORDER BY created_at ASC',
      ).all<{
        id: string
        email: string
        display_name: string
        role: UserRole
        created_at: number
      }>()
      return json({
        users: (results || []).map((u) => ({
          uid: u.id,
          email: u.email,
          displayName: u.display_name,
          role: u.role,
          createdAt: u.created_at,
        })),
      })
    }

    const userMatch = path.match(/^\/api\/users\/([^/]+)$/)
    if (userMatch) {
      const userId = userMatch[1]
      if (method === 'PATCH') {
        const auth = await requireUser(request, env, 'manage_users')
        if ('error' in auth) return auth.error
        const body = await parseJson<{ role?: UserRole; displayName?: string }>(request)
        if (body?.role) {
          await env.DB.prepare('UPDATE users SET role = ? WHERE id = ?').bind(body.role, userId).run()
        }
        if (body?.displayName !== undefined) {
          await env.DB.prepare('UPDATE users SET display_name = ? WHERE id = ?')
            .bind(body.displayName, userId)
            .run()
        }
        return json({ ok: true })
      }
      if (method === 'DELETE') {
        const auth = await requireUser(request, env, 'manage_users')
        if ('error' in auth) return auth.error
        if (auth.user.id === userId) return json({ error: 'Cannot delete yourself' }, { status: 400 })
        await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId).run()
        return json({ ok: true })
      }
    }

    if (path === '/api/invites' && method === 'GET') {
      const auth = await requireUser(request, env, 'manage_users')
      if ('error' in auth) return auth.error
      const { results } = await env.DB.prepare('SELECT * FROM invites ORDER BY created_at DESC').all<{
        id: string
        email: string
        role: UserRole
        created_by: string
        created_at: number
        used: number
      }>()
      return json({
        invites: (results || []).map((i) => ({
          id: i.id,
          email: i.email,
          role: i.role,
          createdBy: i.created_by,
          createdAt: i.created_at,
          used: Boolean(i.used),
        })),
      })
    }

    if (path === '/api/invites' && method === 'POST') {
      const auth = await requireUser(request, env, 'manage_users')
      if ('error' in auth) return auth.error
      const body = await parseJson<{ email?: string; role?: UserRole }>(request)
      const email = body?.email?.trim().toLowerCase() || ''
      if (!email) return json({ error: 'Email required' }, { status: 400 })
      const inviteId = id()
      await env.DB.prepare(
        'INSERT INTO invites (id, email, role, created_by, created_at, used) VALUES (?, ?, ?, ?, ?, 0)',
      )
        .bind(inviteId, email, body?.role || 'author', auth.user.id, Date.now())
        .run()
      return json({ id: inviteId })
    }

    const inviteMatch = path.match(/^\/api\/invites\/([^/]+)$/)
    if (inviteMatch) {
      if (method === 'GET') {
        const invite = await env.DB.prepare('SELECT * FROM invites WHERE id = ?')
          .bind(inviteMatch[1])
          .first<{
            id: string
            email: string
            role: UserRole
            created_by: string
            created_at: number
            used: number
          }>()
        if (!invite) return json({ error: 'Not found' }, { status: 404 })
        return json({
          invite: {
            id: invite.id,
            email: invite.email,
            role: invite.role,
            createdBy: invite.created_by,
            createdAt: invite.created_at,
            used: Boolean(invite.used),
          },
        })
      }
      if (method === 'DELETE') {
        const auth = await requireUser(request, env, 'manage_users')
        if ('error' in auth) return auth.error
        await env.DB.prepare('DELETE FROM invites WHERE id = ?').bind(inviteMatch[1]).run()
        return json({ ok: true })
      }
    }

    // --- Settings / SEO ---
    if (path === '/api/settings' && method === 'GET') {
      const row = await env.DB.prepare('SELECT data_json FROM settings WHERE id = ?')
        .bind('site')
        .first<{ data_json: string }>()
      return json({ settings: mergeSettings(parseJsonValue(row?.data_json, {})) })
    }

    if (path === '/api/settings' && method === 'PUT') {
      const auth = await requireUser(request, env, 'manage_settings')
      if ('error' in auth) return auth.error
      const body = await parseJson<unknown>(request)
      await env.DB.prepare(
        `INSERT INTO settings (id, data_json) VALUES ('site', ?)
         ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json`,
      )
        .bind(JSON.stringify(body || DEFAULT_SETTINGS))
        .run()
      await purgeSitemapCache(env)
      return json({ ok: true })
    }

    if (path === '/api/seo/settings' && method === 'GET') {
      const row = await env.DB.prepare('SELECT data_json FROM settings WHERE id = ?')
        .bind('seo')
        .first<{ data_json: string }>()
      return json({ settings: parseJsonValue(row?.data_json, DEFAULT_SEO_SETTINGS) })
    }

    if (path === '/api/seo/settings' && method === 'PUT') {
      const auth = await requireUser(request, env, 'manage_seo')
      if ('error' in auth) return auth.error
      const body = await parseJson<unknown>(request)
      await env.DB.prepare(
        `INSERT INTO settings (id, data_json) VALUES ('seo', ?)
         ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json`,
      )
        .bind(JSON.stringify(body || DEFAULT_SEO_SETTINGS))
        .run()
      await purgeSitemapCache(env)
      return json({ ok: true })
    }

    if (path === '/api/seo/overrides' && method === 'GET') {
      const { results } = await env.DB.prepare('SELECT * FROM seo_overrides').all<{
        article_id: string
        meta_title: string
        meta_description: string
        focus_keyphrase: string
        no_index: number
      }>()
      const overrides: Record<
        string,
        { metaTitle: string; metaDescription: string; focusKeyphrase: string; noIndex: boolean }
      > = {}
      for (const row of results || []) {
        overrides[row.article_id] = {
          metaTitle: row.meta_title,
          metaDescription: row.meta_description,
          focusKeyphrase: row.focus_keyphrase,
          noIndex: Boolean(row.no_index),
        }
      }
      return json({ overrides })
    }

    const seoOverrideMatch = path.match(/^\/api\/seo\/overrides\/([^/]+)$/)
    if (seoOverrideMatch && method === 'PUT') {
      // Per-article SEO is editable by anyone who can edit articles (authors/editors/admins/seo).
      // Global SEO settings remain gated by manage_seo.
      const auth = await requireUser(request, env, 'edit_own_article')
      if ('error' in auth) return auth.error
      const articleId = seoOverrideMatch[1]
      const body = await parseJson<{
        metaTitle?: string
        metaDescription?: string
        focusKeyphrase?: string
        noIndex?: boolean
      }>(request)
      await env.DB.prepare(
        `INSERT INTO seo_overrides (article_id, meta_title, meta_description, focus_keyphrase, no_index)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(article_id) DO UPDATE SET
           meta_title=excluded.meta_title,
           meta_description=excluded.meta_description,
           focus_keyphrase=excluded.focus_keyphrase,
           no_index=excluded.no_index`,
      )
        .bind(
          articleId,
          body?.metaTitle || '',
          body?.metaDescription || '',
          body?.focusKeyphrase || '',
          body?.noIndex ? 1 : 0,
        )
        .run()
      return json({ ok: true })
    }

    return json({ error: 'Not found' }, { status: 404 })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (/exceeded D1|daily row read limit/i.test(message)) throw err
    console.error(err)
    return json(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      { status: 500 },
    )
  }
}
