import { GAMES } from '../src/data/gameContent'
import { INTERACTIVE_SECTIONS } from '../src/lib/interactiveSections'
import type { Env } from './env'
import { listPillarPaths } from './pillarPages'
import { ensurePollTables } from './polls'
import { articlePublicPath } from './routing'

const BASE = 'https://thefastestsector.com'

const STATIC_PAGES: { loc: string; changefreq: string; priority: string }[] = [
  { loc: '/', changefreq: 'hourly', priority: '1.0' },
  { loc: '/about', changefreq: 'monthly', priority: '0.6' },
  { loc: '/contact', changefreq: 'monthly', priority: '0.5' },
  { loc: '/join', changefreq: 'monthly', priority: '0.6' },
  { loc: '/schedule', changefreq: 'weekly', priority: '0.8' },
  { loc: '/standings', changefreq: 'daily', priority: '0.8' },
  { loc: '/quizzes', changefreq: 'weekly', priority: '0.7' },
  { loc: '/games', changefreq: 'monthly', priority: '0.7' },
  { loc: '/interactive', changefreq: 'monthly', priority: '0.6' },
  { loc: '/interactive/polls', changefreq: 'weekly', priority: '0.6' },
  { loc: '/sector-sweep', changefreq: 'weekly', priority: '0.7' },
  { loc: '/privacy', changefreq: 'yearly', priority: '0.3' },
  { loc: '/policies', changefreq: 'yearly', priority: '0.3' },
  { loc: '/editorial-policy', changefreq: 'yearly', priority: '0.3' },
  { loc: '/corrections-policy', changefreq: 'yearly', priority: '0.3' },
  { loc: '/terms', changefreq: 'yearly', priority: '0.3' },
  { loc: '/category/news', changefreq: 'hourly', priority: '0.9' },
  { loc: '/category/formula-1', changefreq: 'daily', priority: '0.8' },
  { loc: '/category/indycar', changefreq: 'daily', priority: '0.7' },
  { loc: '/category/formula-e', changefreq: 'daily', priority: '0.7' },
  { loc: '/category/feeder-series', changefreq: 'daily', priority: '0.7' },
  { loc: '/category/f1-academy', changefreq: 'daily', priority: '0.7' },
  { loc: '/category/exclusive', changefreq: 'weekly', priority: '0.6' },
  { loc: '/category/other', changefreq: 'weekly', priority: '0.5' },
]

export interface SitemapEntry {
  loc: string
  lastmod: string
  changefreq: string
  priority: string
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function toIsoDate(ts: number | string | null | undefined): string {
  if (!ts) return new Date().toISOString().slice(0, 10)
  const date = new Date(typeof ts === 'number' ? ts : Date.parse(String(ts)))
  if (Number.isNaN(date.getTime())) return new Date().toISOString().slice(0, 10)
  return date.toISOString().slice(0, 10)
}

export function renderSitemap(entries: SitemapEntry[]): string {
  const body = entries
    .map(
      (entry) => `  <url>
    <loc>${escapeXml(entry.loc)}</loc>
    <lastmod>${entry.lastmod}</lastmod>
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
  </url>`,
    )
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${body}
</urlset>
`
}

export async function buildSitemap(env: Env): Promise<string> {
  await ensurePollTables(env)
  const today = toIsoDate(Date.now())
  const entries: SitemapEntry[] = STATIC_PAGES.map((page) => ({
    loc: `${BASE}${page.loc}`,
    lastmod: today,
    changefreq: page.changefreq,
    priority: page.priority,
  }))

  const articles = await env.DB.prepare(
    `SELECT category, slug, updated_at, published_at FROM articles WHERE status = 'published'`,
  ).all<{ category: string; slug: string; updated_at: number; published_at: number | null }>()
  for (const row of articles.results ?? []) {
    if (!row.slug) continue
    entries.push({
      loc: `${BASE}${articlePublicPath(row.category, row.slug)}`,
      lastmod: toIsoDate(row.updated_at || row.published_at),
      changefreq: 'weekly',
      priority: '0.7',
    })
  }

  const quizzes = await env.DB.prepare(
    `SELECT slug, updated_at FROM quizzes WHERE status = 'published'`,
  ).all<{ slug: string; updated_at: number }>()
  for (const row of quizzes.results ?? []) {
    if (!row.slug) continue
    entries.push({
      loc: `${BASE}/quiz/${encodeURIComponent(row.slug)}`,
      lastmod: toIsoDate(row.updated_at),
      changefreq: 'monthly',
      priority: '0.6',
    })
  }

  const polls = await env.DB.prepare(
    `SELECT slug, kind, updated_at FROM polls WHERE status = 'published'`,
  ).all<{ slug: string; kind: string; updated_at: number }>()
  for (const row of polls.results ?? []) {
    if (!row.slug) continue
    const section = row.kind === 'prediction' ? 'predictions' : 'polls'
    entries.push({
      loc: `${BASE}/interactive/${section}/${encodeURIComponent(row.slug)}`,
      lastmod: toIsoDate(row.updated_at),
      changefreq: 'weekly',
      priority: '0.6',
    })
  }

  const authors = await env.DB.prepare(`SELECT id FROM authors`).all<{ id: string }>()
  for (const row of authors.results ?? []) {
    if (!row.id) continue
    entries.push({
      loc: `${BASE}/author/${encodeURIComponent(row.id)}`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.4',
    })
  }

  const team = await env.DB.prepare(`SELECT id, updated_at FROM team_page_members`).all<{
    id: string
    updated_at: number
  }>()
  for (const row of team.results ?? []) {
    if (!row.id) continue
    entries.push({
      loc: `${BASE}/team/${encodeURIComponent(row.id)}`,
      lastmod: toIsoDate(row.updated_at),
      changefreq: 'monthly',
      priority: '0.4',
    })
  }

  for (const game of GAMES) {
    entries.push({
      loc: `${BASE}/games/${game.id}`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.5',
    })
  }
  for (const section of INTERACTIVE_SECTIONS) {
    const loc = `${BASE}/interactive/${section.key}`
    if (entries.some((entry) => entry.loc === loc)) continue
    entries.push({
      loc,
      lastmod: today,
      changefreq: 'weekly',
      priority: '0.5',
    })
  }
  for (const pillarPath of await listPillarPaths(env)) {
    entries.push({
      loc: `${BASE}${pillarPath}`,
      lastmod: today,
      changefreq: 'daily',
      priority: pillarPath.split('/').length > 2 ? '0.6' : '0.8',
    })
  }

  return renderSitemap(entries)
}
