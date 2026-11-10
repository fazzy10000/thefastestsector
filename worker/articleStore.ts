import { rewriteArticleLinks } from '../src/lib/articleLinks'
import { RESERVED_ARTICLE_SLUGS } from '../src/lib/pillars'
import { slugify } from '../src/lib/slug'
import type { Env } from './env'
import { ARTICLE_SLUG_CLASH, ARTICLE_SLUG_REDIRECT_DELETE } from './articleSql'
import { articlePublicPath } from './routing'

export class SlugRejected extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SlugRejected'
  }
}

/** Save a clean slug and remember the previous one so the old URL can 301. */
export async function claimSlug(
  env: Env,
  articleId: string,
  rawSlug: string,
  previousSlug: string | null,
): Promise<string> {
  const slug = slugify(rawSlug)
  if (!slug) throw new SlugRejected('Slug is empty after removing punctuation')
  if (RESERVED_ARTICLE_SLUGS.has(slug)) {
    throw new SlugRejected('That slug is reserved for a series page')
  }

  const clash = await env.DB.prepare(ARTICLE_SLUG_CLASH)
    .bind(slug, articleId)
    .first<{ id: string }>()
  if (clash) throw new SlugRejected('Another article already uses that slug')

  await env.DB.prepare(ARTICLE_SLUG_REDIRECT_DELETE).bind(slug).run()

  if (previousSlug && previousSlug !== slug) {
    await env.DB.prepare(
      `INSERT INTO article_slug_redirects (slug, article_id, created_at)
       VALUES (?, ?, ?)
       ON CONFLICT(slug) DO UPDATE SET article_id = excluded.article_id, created_at = excluded.created_at`,
    )
      .bind(previousSlug, articleId, Date.now())
      .run()
  }
  return slug
}

export async function cleanStoredContent(env: Env, html: string): Promise<string> {
  if (!html) return html
  const map = new Map<string, string>()
  const articles = await env.DB.prepare(
    `SELECT category, slug FROM articles WHERE status = 'published'`,
  ).all<{ category: string; slug: string }>()
  for (const row of articles.results ?? []) {
    if (!row.slug) continue
    map.set(row.slug.toLowerCase(), articlePublicPath(row.category, row.slug))
  }
  try {
    const redirects = await env.DB.prepare(
      `SELECT r.slug AS old_slug, a.category, a.slug
       FROM article_slug_redirects r
       JOIN articles a ON a.id = r.article_id
       WHERE a.status = 'published'`,
    ).all<{ old_slug: string; category: string; slug: string }>()
    for (const row of redirects.results ?? []) {
      map.set(row.old_slug.toLowerCase(), articlePublicPath(row.category, row.slug))
    }
  } catch {
    // The redirect table is created with the slug migration.
  }
  return rewriteArticleLinks(html, (slug) => map.get(slug.toLowerCase()) ?? null)
}
