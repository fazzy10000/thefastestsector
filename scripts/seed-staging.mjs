/**
 * Seed the staging D1 + R2 from production (last 30 days of content + one admin).
 *
 * Usage:
 *   npm run seed:staging
 *   STAGING_ADMIN_PASSWORD=Secret1! npm run seed:staging
 *
 * Never points staging bindings at production D1/R2.
 */
import { spawnSync } from 'node:child_process'
import { createHash, pbkdf2Sync, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const PROD_DB = 'thefastestsector'
const STAGING_DB = 'thefastestsector-staging'
const PROD_R2 = 'tfs-images'
const STAGING_R2 = 'tfs-images-staging'
const DAY_MS = 86_400_000
const SINCE = Date.now() - 30 * DAY_MS

const STAGING_ADMIN = {
  id: 'staging-admin',
  email: 'admin@staging.local',
  displayName: 'Staging Admin',
  password: process.env.STAGING_ADMIN_PASSWORD || 'StagingAdmin1!',
}

function b64url(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

function hashPassword(password) {
  const salt = randomBytes(16)
  const hash = pbkdf2Sync(password, salt, 100_000, 32, 'sha256')
  return `pbkdf2$${b64url(salt)}$${b64url(hash)}`
}

function sqlString(value) {
  if (value === null || value === undefined) return 'NULL'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL'
  return `'${String(value).replace(/'/g, "''")}'`
}

const wranglerJs = path.join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js')

function runWrangler(args, opts = {}) {
  const result = spawnSync(process.execPath, [wranglerJs, ...args], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
    ...opts,
  })
  if (result.status !== 0) {
    console.error(result.stdout)
    console.error(result.stderr)
    throw new Error(`wrangler ${args.join(' ')} failed (${result.status})`)
  }
  return result.stdout || ''
}

function d1File(database, filePath) {
  return runWrangler(['d1', 'execute', database, '--remote', '--yes', `--file=${filePath}`])
}

/** SELECT via --command=... with node argv so Windows does not split on commas. */
function d1Json(database, command) {
  const out = runWrangler([
    'd1',
    'execute',
    database,
    '--remote',
    '--json',
    `--command=${command}`,
  ])
  const start = out.indexOf('[')
  if (start < 0) throw new Error(`No JSON from d1 execute: ${out.slice(0, 200)}`)
  const parsed = JSON.parse(out.slice(start))
  const block = Array.isArray(parsed) ? parsed[0] : parsed
  if (!block?.success && block?.success !== undefined) {
    throw new Error(`D1 command failed: ${command.slice(0, 120)}`)
  }
  return block?.results || []
}

const MAX_SQL_BYTES = 90_000

function fitSqlText(value, maxBytes = 60_000) {
  let text = String(value ?? '')
    .replace(/src=(["'])data:[\s\S]*?\1/gi, 'src=""')
    .replace(/url\((["']?)data:[\s\S]*?\1\)/gi, 'url()')
  while (text && Buffer.byteLength(sqlString(text), 'utf8') > maxBytes) {
    text = text.slice(0, Math.floor(text.length * 0.7))
  }
  if (text.length < String(value ?? '').length) {
    text += '\n<p><em>[Staging seed truncated a long field.]</em></p>'
  }
  return text
}

/** Drop inline data-URLs and cap length so D1 accepts the INSERT. */
function shrinkForD1(row) {
  const next = { ...row }
  if (typeof next.content === 'string') next.content = fitSqlText(next.content)
  if (typeof next.excerpt === 'string') next.excerpt = fitSqlText(next.excerpt, 8_000)
  return next
}

function insertSql(table, rows, columns) {
  if (!rows.length || !columns.length) return []
  return rows.map((row) => {
    const values = columns.map((col) => sqlString(row[col]))
    return `INSERT OR REPLACE INTO ${table} (${columns.join(', ')}) VALUES (${values.join(', ')})`
  })
}

function writeAndRun(database, statements, label, chunkSize = 25) {
  if (!statements.length) {
    console.log(`Skip ${label} (0 rows)`)
    return
  }
  for (let i = 0; i < statements.length; i += chunkSize) {
    const chunk = statements.slice(i, i + chunkSize)
    const body = chunk.join(';\n') + ';\n'
    if (Buffer.byteLength(body, 'utf8') > MAX_SQL_BYTES) {
      console.warn(`Skipping oversized ${label} batch starting at ${i + 1}`)
      if (chunkSize > 1) {
        writeAndRun(database, chunk, `${label}-one`, 1)
      }
      continue
    }
    const tmp = path.join(root, `.seed-staging-${label}-${i}.sql`)
    fs.writeFileSync(tmp, body, 'utf8')
    try {
      console.log(`Writing ${label} ${i + 1}-${i + chunk.length} of ${statements.length}...`)
      d1File(database, tmp)
    } catch (err) {
      if (chunkSize === 1 && /TOOBIG|too long|too big/i.test(String(err.message || err))) {
        console.warn(`Skipping ${label} #${i + 1} after D1 rejected the statement`)
        continue
      }
      throw err
    } finally {
      try {
        fs.unlinkSync(tmp)
      } catch {
        // ignore
      }
    }
  }
}

function mediaKeysFromText(text) {
  const keys = new Set()
  const value = String(text || '')
  const patterns = [
    /\/media\/((?:images|videos)\/[^\s"'\\?]+)/gi,
    /https:\/\/pub-[a-z0-9]+\.r2\.dev\/((?:images|videos)\/[^\s"'\\?]+)/gi,
    /https:\/\/[^/\s"']+\/media\/((?:images|videos)\/[^\s"'\\?]+)/gi,
  ]
  for (const re of patterns) {
    for (const match of value.matchAll(re)) {
      keys.add(decodeURIComponent(match[1].replace(/\/+$/, '')))
    }
  }
  return keys
}

function copyR2Object(key) {
  const tmp = path.join(os.tmpdir(), `tfs-r2-${createHash('sha1').update(key).digest('hex')}`)
  try {
    runWrangler(['r2', 'object', 'get', `${PROD_R2}/${key}`, `--file=${tmp}`, '--remote'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    runWrangler(['r2', 'object', 'put', `${STAGING_R2}/${key}`, `--file=${tmp}`, '--remote'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return true
  } catch (err) {
    console.warn(`R2 copy skipped for ${key}: ${err.message}`)
    return false
  } finally {
    try {
      fs.unlinkSync(tmp)
    } catch {
      // ignore
    }
  }
}

console.log(`Seeding staging from production (since ${new Date(SINCE).toISOString()})`)

console.log('Applying schema to staging...')
d1File(STAGING_DB, path.join(root, 'worker', 'schema.sql'))

const adminHash = hashPassword(STAGING_ADMIN.password)
writeAndRun(
  STAGING_DB,
  [
    `INSERT OR REPLACE INTO users (id, email, password_hash, display_name, role, created_at)
     VALUES (${sqlString(STAGING_ADMIN.id)}, ${sqlString(STAGING_ADMIN.email)}, ${sqlString(adminHash)},
             ${sqlString(STAGING_ADMIN.displayName)}, 'admin', ${Date.now()})`,
  ],
  'admin',
)

const articleIds = d1Json(
  PROD_DB,
  `SELECT id FROM articles WHERE COALESCE(published_at, updated_at, created_at) >= ${SINCE}`,
).map((row) => row.id)
console.log(`Articles to copy: ${articleIds.length}`)
const articles = []
for (const id of articleIds) {
  const rows = d1Json(PROD_DB, `SELECT * FROM articles WHERE id = ${sqlString(id)}`)
  if (rows[0]) articles.push(shrinkForD1(rows[0]))
}
const articleSlugs = articles.map((a) => a.slug).filter(Boolean)
const idList = articleIds.map(sqlString).join(', ') || "''"
const slugList = articleSlugs.map(sqlString).join(', ') || "''"
const articleCols = [
  'id',
  'title',
  'slug',
  'excerpt',
  'content',
  'featured_image',
  'category',
  'content_type',
  'tags_json',
  'author',
  'author_id',
  'editor',
  'editor_id',
  'reviewed_by',
  'reviewed_by_id',
  'reviewed_at',
  'status',
  'featured',
  'scheduled_at',
  'created_at',
  'updated_at',
  'published_at',
]

writeAndRun(STAGING_DB, insertSql('articles', articles, articleCols), 'articles', 1)

const redirects = articleIds.length
  ? d1Json(PROD_DB, `SELECT * FROM article_slug_redirects WHERE article_id IN (${idList})`)
  : []
writeAndRun(
  STAGING_DB,
  insertSql('article_slug_redirects', redirects, ['slug', 'article_id', 'created_at']),
  'redirects',
)

const versions = articleIds.length
  ? d1Json(PROD_DB, `SELECT * FROM article_versions WHERE article_id IN (${idList})`).map(shrinkForD1)
  : []
const versionCols = versions[0] ? Object.keys(versions[0]) : []
writeAndRun(STAGING_DB, insertSql('article_versions', versions, versionCols), 'versions', 1)

const authors = d1Json(PROD_DB, `SELECT * FROM authors`)
writeAndRun(
  STAGING_DB,
  insertSql('authors', authors, [
    'id',
    'name',
    'bio',
    'avatar',
    'twitter',
    'instagram',
    'linkedin',
  ]),
  'authors',
)

const team = d1Json(PROD_DB, `SELECT * FROM team_page_members`)
const teamCols = team[0] ? Object.keys(team[0]) : []
writeAndRun(STAGING_DB, insertSql('team_page_members', team, teamCols), 'team')

const mediaRecent = d1Json(PROD_DB, `SELECT * FROM media WHERE created_at >= ${SINCE}`)
const mediaCols = mediaRecent[0]
  ? Object.keys(mediaRecent[0])
  : ['id', 'filename', 'url', 'content_type', 'size', 'uploaded_by', 'created_at']
writeAndRun(STAGING_DB, insertSql('media', mediaRecent, mediaCols), 'media')

const settings = d1Json(PROD_DB, `SELECT * FROM settings`)
writeAndRun(STAGING_DB, insertSql('settings', settings, ['id', 'data_json']), 'settings')

const ads = d1Json(PROD_DB, `SELECT * FROM ads`)
const adsCols = ads[0] ? Object.keys(ads[0]) : []
writeAndRun(STAGING_DB, insertSql('ads', ads, adsCols), 'ads')

const quizzes = d1Json(PROD_DB, `SELECT * FROM quizzes`)
const quizCols = quizzes[0] ? Object.keys(quizzes[0]) : []
writeAndRun(STAGING_DB, insertSql('quizzes', quizzes, quizCols), 'quizzes')

const games = d1Json(PROD_DB, `SELECT * FROM games_content`)
const gamesCols = games[0] ? Object.keys(games[0]) : []
writeAndRun(STAGING_DB, insertSql('games_content', games, gamesCols), 'games')

const seo = d1Json(PROD_DB, `SELECT * FROM seo_overrides`)
const seoCols = seo[0] ? Object.keys(seo[0]) : []
writeAndRun(STAGING_DB, insertSql('seo_overrides', seo, seoCols), 'seo')

try {
  const schedule = d1Json(PROD_DB, `SELECT * FROM schedule_snapshot`)
  const scheduleCols = schedule[0] ? Object.keys(schedule[0]) : []
  writeAndRun(STAGING_DB, insertSql('schedule_snapshot', schedule, scheduleCols), 'schedule')
} catch (err) {
  console.warn(`schedule_snapshot skipped: ${err.message}`)
}

try {
  const standings = d1Json(PROD_DB, `SELECT * FROM standings_snapshot`)
  const standingsCols = standings[0] ? Object.keys(standings[0]) : []
  writeAndRun(STAGING_DB, insertSql('standings_snapshot', standings, standingsCols), 'standings')
} catch (err) {
  console.warn(`standings_snapshot skipped: ${err.message}`)
}

if (articleIds.length) {
  const likes = d1Json(
    PROD_DB,
    `SELECT * FROM article_likes WHERE article_id IN (${idList}) AND created_at >= ${SINCE}`,
  )
  writeAndRun(
    STAGING_DB,
    insertSql('article_likes', likes, likes[0] ? Object.keys(likes[0]) : []),
    'likes',
  )

  const comments = d1Json(
    PROD_DB,
    `SELECT * FROM article_comments WHERE article_id IN (${idList}) AND created_at >= ${SINCE}`,
  )
  writeAndRun(
    STAGING_DB,
    insertSql('article_comments', comments, comments[0] ? Object.keys(comments[0]) : []),
    'comments',
  )

  const shares = d1Json(
    PROD_DB,
    `SELECT * FROM article_shares WHERE article_id IN (${idList}) AND created_at >= ${SINCE}`,
  )
  writeAndRun(
    STAGING_DB,
    insertSql('article_shares', shares, shares[0] ? Object.keys(shares[0]) : []),
    'shares',
  )

  const views = d1Json(
    PROD_DB,
    `SELECT * FROM page_views
     WHERE created_at >= ${SINCE}
       AND (article_slug IN (${slugList}) OR article_slug = '')
     LIMIT 1000`,
  )
  writeAndRun(
    STAGING_DB,
    insertSql('page_views', views, views[0] ? Object.keys(views[0]) : []),
    'page_views',
    20,
  )
}

const r2Keys = new Set()
for (const row of mediaRecent) {
  for (const key of mediaKeysFromText(row.url)) r2Keys.add(key)
}
for (const article of articles) {
  for (const key of mediaKeysFromText(article.featured_image)) r2Keys.add(key)
  for (const key of mediaKeysFromText(article.content)) r2Keys.add(key)
}
for (const author of authors) {
  for (const key of mediaKeysFromText(author.avatar)) r2Keys.add(key)
}
for (const member of team) {
  for (const key of mediaKeysFromText(member.avatar)) r2Keys.add(key)
}
for (const ad of ads) {
  for (const key of mediaKeysFromText(ad.image_url)) r2Keys.add(key)
  for (const key of mediaKeysFromText(ad.html)) r2Keys.add(key)
}

console.log(`Copying ${r2Keys.size} R2 objects to ${STAGING_R2}...`)
let copied = 0
for (const key of r2Keys) {
  if (copyR2Object(key)) copied += 1
}
console.log(`R2 copied: ${copied}/${r2Keys.size}`)

console.log(`
Staging seed complete.
  Admin email: ${STAGING_ADMIN.email}
  Admin password: (STAGING_ADMIN_PASSWORD or default StagingAdmin1!)
  Site login is bypassed when APP_ENV=staging; use Cloudflare Access on the host.
`)
