/** Slug lookups stay equality matches so SQLite can use the unique index. */
export const ARTICLE_BY_SLUG = `SELECT category, slug, status FROM articles WHERE slug = ? LIMIT 1`

export const ARTICLE_REDIRECT_BY_SLUG = `SELECT a.category, a.slug, a.status
     FROM article_slug_redirects r
     JOIN articles a ON a.id = r.article_id
     WHERE r.slug = ?
     LIMIT 1`

export const ARTICLE_PRERENDER_BY_SLUG = `SELECT title, excerpt, content, category, slug, author, published_at, status, featured_image
       FROM articles WHERE slug = ? LIMIT 1`

export const ARTICLE_SLUG_CLASH = `SELECT id FROM articles WHERE slug = ? AND id != ? LIMIT 1`

export const ARTICLE_ROW_BY_SLUG = `SELECT * FROM articles WHERE slug = ?`

export const ARTICLE_SLUG_REDIRECT_DELETE = `DELETE FROM article_slug_redirects WHERE slug = ?`
