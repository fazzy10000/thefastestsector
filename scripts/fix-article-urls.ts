/**
 * One-off: clean article slugs, remember the old ones, and rewrite stored links.
 * Run: node --experimental-strip-types scripts/fix-article-urls.ts
 */
import fs from 'fs'
import { rewriteArticleLinks } from '../src/lib/articleLinks.ts'
import { slugify } from '../src/lib/slug.ts'
import { articlePublicPath } from '../worker/routing.ts'

const ACCOUNT = 'da93418462621e29075799bb33899629'
const DATABASE = 'fa2fad1d-8c5a-43a4-bdbd-02d9caeb691d'
const CAMERA_ALIAS = 'camera-to-replace-ocon-have-haas-made-the-right-call'
const CAMERA_TARGET = 'camara-replaces-ocon-have-haas-made-the-right-call'

const toml = fs.readFileSync(
  `${process.env.USERPROFILE}/AppData/Roaming/xdg.config/.wrangler/config/default.toml`,
  'utf8',
)
const token = toml.match(/oauth_token\s*=\s*"([^"]+)"/)?.[1]
if (!token) throw new Error('No Cloudflare token')

interface ArticleRow {
  id: string
  category: string
  slug: string
  content: string
  status: string
}

async function query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/d1/database/${DATABASE}/query`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql, params }),
    },
  )
  const body = (await response.json()) as {
    success: boolean
    errors?: { message: string }[]
    result?: { results: T[] }[]
  }
  if (!body.success) throw new Error(body.errors?.map((err) => err.message).join('; ') || 'D1 query failed')
  return body.result?.[0]?.results ?? []
}

await query(
  `CREATE TABLE IF NOT EXISTS article_slug_redirects (
     slug TEXT PRIMARY KEY,
     article_id TEXT NOT NULL,
     created_at INTEGER NOT NULL
   )`,
)

const articles = await query<ArticleRow>(
  `SELECT id, category, slug, content, status FROM articles`,
)

const taken = new Map<string, string>()
for (const article of articles) taken.set(article.slug.toLowerCase(), article.id)

const renames: { id: string; from: string; to: string }[] = []
for (const article of articles) {
  const next = slugify(article.slug)
  if (!next || next === article.slug) continue
  const owner = taken.get(next)
  if (owner && owner !== article.id) {
    console.log(`skip ${article.slug} -> ${next} (already used)`)
    continue
  }
  taken.set(next, article.id)
  renames.push({ id: article.id, from: article.slug, to: next })
}

console.log(`renaming ${renames.length} slugs`)
for (const rename of renames) {
  await query(`UPDATE articles SET slug = ? WHERE id = ?`, [rename.to, rename.id])
  await query(
    `INSERT INTO article_slug_redirects (slug, article_id, created_at)
     VALUES (?, ?, ?)
     ON CONFLICT(slug) DO UPDATE SET article_id = excluded.article_id, created_at = excluded.created_at`,
    [rename.from, rename.id, Date.now()],
  )
  console.log(`${rename.from} -> ${rename.to}`)
}

const slugToPath = new Map<string, string>()
for (const article of articles) {
  if (article.status !== 'published') continue
  const rename = renames.find((item) => item.id === article.id)
  const slug = rename?.to ?? article.slug
  const path = articlePublicPath(article.category, slug)
  slugToPath.set(slug.toLowerCase(), path)
  slugToPath.set(article.slug.toLowerCase(), path)
}
const storedRedirects = await query<{ slug: string; category: string; live: string }>(
  `SELECT r.slug AS slug, a.category AS category, a.slug AS live
   FROM article_slug_redirects r
   JOIN articles a ON a.id = r.article_id
   WHERE a.status = 'published'`,
)
for (const row of storedRedirects) {
  slugToPath.set(row.slug.toLowerCase(), articlePublicPath(row.category, row.live))
}

let rewritten = 0
for (const article of articles) {
  const next = rewriteArticleLinks(article.content || '', (slug) => slugToPath.get(slug) ?? null)
  if (next === (article.content || '')) continue
  await query(`UPDATE articles SET content = ? WHERE id = ?`, [next, article.id])
  rewritten += 1
}
console.log(`rewrote links in ${rewritten} articles`)

const camera = articles.find((article) => article.slug === CAMERA_TARGET)
if (camera && !articles.some((article) => article.slug === CAMERA_ALIAS)) {
  await query(
    `INSERT INTO article_slug_redirects (slug, article_id, created_at)
     VALUES (?, ?, ?)
     ON CONFLICT(slug) DO UPDATE SET article_id = excluded.article_id, created_at = excluded.created_at`,
    [CAMERA_ALIAS, camera.id, Date.now()],
  )
  console.log(`alias ${CAMERA_ALIAS} -> ${CAMERA_TARGET}`)
}
