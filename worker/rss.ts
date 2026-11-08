import type { Env } from './env'

const SITE = 'https://thefastestsector.com'
const CHANNEL_TITLE = 'The Fastest Sector'
const CHANNEL_DESCRIPTION =
  'Home of quick, quirky and reliable motorsport content.'
const FEED_LIMIT = 30

type FeedRow = {
  title: string
  slug: string
  excerpt: string
  category: string
  author: string
  featured_image: string
  published_at: number | null
  created_at: number
}

function escapeXml(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function articleLink(category: string, slug: string): string {
  const cat = (category || 'other').trim() || 'other'
  const s = (slug || '').trim()
  return `${SITE}/${cat}/${s}`
}

function toRfc822(ts: number | null | undefined): string {
  const n = typeof ts === 'number' && !Number.isNaN(ts) && ts > 0 ? ts : Date.now()
  return new Date(n).toUTCString()
}

function absoluteMediaUrl(raw: string): string {
  const value = (raw || '').trim()
  if (!value) return ''
  if (/^https?:\/\//i.test(value)) return value
  if (value.startsWith('//')) return `https:${value}`
  if (value.startsWith('/')) return `${SITE}${value}`
  return value
}

function enclosureType(url: string): string {
  const lower = url.toLowerCase()
  if (lower.endsWith('.png')) return 'image/png'
  if (lower.endsWith('.gif')) return 'image/gif'
  if (lower.endsWith('.webp')) return 'image/webp'
  if (lower.endsWith('.svg')) return 'image/svg+xml'
  return 'image/jpeg'
}

function buildRssXml(rows: FeedRow[]): string {
  const lastBuild = toRfc822(rows[0]?.published_at ?? rows[0]?.created_at ?? Date.now())
  const items = rows
    .filter((r) => r.slug)
    .map((r) => {
      const link = articleLink(r.category, r.slug)
      const pub = toRfc822(r.published_at ?? r.created_at)
      const imageUrl = absoluteMediaUrl(r.featured_image)
      const enclosure = imageUrl
        ? `\n      <enclosure url="${escapeXml(imageUrl)}" length="0" type="${enclosureType(imageUrl)}" />`
        : ''
      const author = (r.author || '').trim()
      return `    <item>
      <title>${escapeXml(r.title || 'Untitled')}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <description>${escapeXml(r.excerpt || '')}</description>
      <pubDate>${pub}</pubDate>${author ? `\n      <author>${escapeXml(author)}</author>` : ''}${enclosure}
    </item>`
    })
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${escapeXml(CHANNEL_TITLE)}</title>
    <link>${SITE}/</link>
    <description>${escapeXml(CHANNEL_DESCRIPTION)}</description>
    <language>en-us</language>
    <lastBuildDate>${lastBuild}</lastBuildDate>
${items}
  </channel>
</rss>
`
}

export async function handleRss(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT title, slug, excerpt, category, author, featured_image, published_at, created_at
     FROM articles
     WHERE status = 'published'
     ORDER BY COALESCE(published_at, created_at) DESC
     LIMIT ?`,
  )
    .bind(FEED_LIMIT)
    .all<FeedRow>()

  const xml = buildRssXml(results || [])
  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
    },
  })
}
