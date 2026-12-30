#!/usr/bin/env node
/**
 * Restore old WordPress article images onto staging only.
 *
 *   node scripts/restore-wp-media-staging.mjs --tar C:\path\to\media-export.tar
 *   node scripts/restore-wp-media-staging.mjs --tar ... --apply
 *   node scripts/restore-wp-media-staging.mjs --rollback
 *
 * Production D1 is read with SELECT only. Production R2 is never used.
 */
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  assertSelectOnly,
  assertStagingTarget,
  buildUniqueAnchors,
  contentTypeForName,
  extractWpUploadUrls,
  indexTarFiles,
  matchUploadUrl,
  r2KeyFor,
  rewriteWpUrls,
} from './lib/wp-media-restore.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const STAGING_DB = 'thefastestsector-staging'
const STAGING_R2 = 'tfs-images-staging'
const PROD_DB = 'thefastestsector'
const OUT_DIR = path.join(root, '.restore-wp-media')
const wranglerJs = path.join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js')
const APPLY = process.argv.includes('--apply')
const ROLLBACK = process.argv.includes('--rollback')
const tarArg = process.argv.find((arg, i) => process.argv[i - 1] === '--tar')
const TAR_PATH =
  tarArg ||
  process.env.WP_MEDIA_TAR ||
  'C:\\Users\\Lesli\\Downloads\\media-export-196819860-from-0-to-13647.tar'
const MAX_EDGE = 1600
const SHRINK_OVER = 2 * 1024 * 1024

assertStagingTarget(STAGING_DB, STAGING_R2)

function run(cmd, args, opts = {}) {
  const binary = Boolean(opts.binary)
  const result = spawnSync(cmd, args, {
    cwd: root,
    encoding: binary ? null : 'utf8',
    windowsHide: true,
    maxBuffer: 128 * 1024 * 1024,
  })
  if (result.status !== 0) {
    const err = binary ? Buffer.from(result.stderr || []).toString('utf8') : result.stderr
    const out = binary ? Buffer.from(result.stdout || []).toString('utf8') : result.stdout
    throw new Error(err || out || `${cmd} failed`)
  }
  return result.stdout || (binary ? Buffer.alloc(0) : '')
}

function wrangler(args) {
  return run(process.execPath, [wranglerJs, ...args])
}

function wranglerAsync(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [wranglerJs, ...args], {
      cwd: root,
      windowsHide: true,
    })
    let stderr = ''
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(stderr || `wrangler ${args.join(' ')} failed (${code})`))
    })
  })
}

async function mapPool(items, limit, worker) {
  const pending = new Set()
  for (const item of items) {
    const task = Promise.resolve().then(() => worker(item))
    pending.add(task)
    task.finally(() => pending.delete(task))
    if (pending.size >= limit) await Promise.race(pending)
  }
  await Promise.all(pending)
}

function sqlString(value) {
  if (value === null || value === undefined) return 'NULL'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL'
  return `'${String(value).replace(/'/g, "''")}'`
}

function d1Json(database, command) {
  const sql = database === PROD_DB ? assertSelectOnly(command) : command
  const out = wrangler(['d1', 'execute', database, '--remote', '--json', `--command=${sql}`])
  const start = out.indexOf('[')
  if (start < 0) throw new Error(`No JSON from d1 execute: ${out.slice(0, 200)}`)
  const parsed = JSON.parse(out.slice(start))
  const block = Array.isArray(parsed) ? parsed[0] : parsed
  return block?.results || []
}

function d1File(database, filePath) {
  if (database !== STAGING_DB) throw new Error('Refusing to write a non-staging database')
  return wrangler(['d1', 'execute', database, '--remote', '--yes', `--file=${filePath}`])
}

function writeSql(name, sql) {
  fs.mkdirSync(OUT_DIR, { recursive: true })
  const file = path.join(OUT_DIR, name)
  fs.writeFileSync(file, sql, 'utf8')
  return file
}

function extractTar(tarPath) {
  const dest = path.join(OUT_DIR, 'extract')
  fs.mkdirSync(dest, { recursive: true })
  if (!fs.existsSync(path.join(dest, '.extracted'))) {
    run('tar', ['-xf', tarPath, '-C', dest])
    fs.writeFileSync(path.join(dest, '.extracted'), 'ok')
  }
  return dest
}

function parseTarIndex(tarPath) {
  const dest = extractTar(tarPath)
  const listing = run('tar', ['-tf', tarPath])
    .split(/\r?\n/)
    .map((line) => line.replace(/^\.\//, ''))
    .filter((line) => line && !line.endsWith('/'))
  const files = listing.map((entry, index) => {
    const buf = fs.readFileSync(path.join(dest, entry))
    const hash = createHash('sha256').update(buf).digest('hex')
    return { path: entry, hash, size: buf.length, index }
  })
  return { dest, index: indexTarFiles(files) }
}

async function maybeShrink(filePath, name) {
  const stat = fs.statSync(filePath)
  if (stat.size <= SHRINK_OVER) return filePath
  let sharp
  try {
    sharp = (await import('sharp')).default
  } catch {
    console.warn(`sharp missing; leaving oversized file as-is: ${name}`)
    return filePath
  }
  const out = `${filePath}.shrunk`
  const image = sharp(filePath, { failOn: 'none' })
  const meta = await image.metadata()
  const pipeline = image.rotate().resize({
    width: MAX_EDGE,
    height: MAX_EDGE,
    fit: 'inside',
    withoutEnlargement: true,
  })
  if (meta.format === 'png') await pipeline.png({ compressionLevel: 8 }).toFile(out)
  else if (meta.format === 'webp') await pipeline.webp({ quality: 78 }).toFile(out)
  else if (meta.format === 'avif') await pipeline.avif({ quality: 55 }).toFile(out)
  else await pipeline.jpeg({ quality: 78, mozjpeg: true }).toFile(out)
  return out
}

function loadOverrides() {
  const file = path.join(root, 'scripts', 'wp-media-overrides.json')
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function pageArticles(database, whereSql) {
  const rows = []
  for (let offset = 0; offset < 5000; offset += 40) {
    const chunk = d1Json(
      database,
      `SELECT * FROM articles WHERE ${whereSql} ORDER BY id LIMIT 40 OFFSET ${offset}`,
    )
    rows.push(...chunk)
    if (chunk.length < 40) break
  }
  return rows
}

function insertArticleSql(row) {
  const cols = [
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
  const values = cols.map((col) => sqlString(row[col] ?? (col.endsWith('_at') ? null : '')))
  return `INSERT OR IGNORE INTO articles (${cols.join(', ')}) VALUES (${values.join(', ')})`
}

function contentStatements(id, content) {
  const statements = [`UPDATE articles SET content = '' WHERE id = ${sqlString(id)}`]
  const text = String(content || '')
  const size = 12000
  for (let i = 0; i < text.length; i += size) {
    statements.push(
      `UPDATE articles SET content = content || ${sqlString(text.slice(i, i + size))} WHERE id = ${sqlString(id)}`,
    )
  }
  return statements
}

function writeChunkedContent(id, content) {
  const file = writeSql(
    `content-${id.replace(/[^a-zA-Z0-9_-]/g, '_')}.sql`,
    contentStatements(id, content).join(';\n') + ';\n',
  )
  d1File(STAGING_DB, file)
}

function runStatementBatches(statements, label) {
  let batch = []
  let bytes = 0
  let part = 0
  const flush = () => {
    if (!batch.length) return
    d1File(STAGING_DB, writeSql(`${label}-${part}.sql`, batch.join(';\n') + ';\n'))
    part += 1
    batch = []
    bytes = 0
  }
  for (const statement of statements) {
    const size = Buffer.byteLength(statement, 'utf8') + 2
    if (batch.length && bytes + size > 80_000) flush()
    batch.push(statement)
    bytes += size
  }
  flush()
}

async function rollback() {
  const backup = path.join(OUT_DIR, 'staging-backup.json')
  if (!fs.existsSync(backup)) throw new Error('No staging backup found')
  const rows = JSON.parse(fs.readFileSync(backup, 'utf8'))
  for (const row of rows) {
    const file = writeSql(
      `rollback-${row.id}.sql`,
      `UPDATE articles SET featured_image = ${sqlString(row.featured_image)}, content = ${sqlString('')} WHERE id = ${sqlString(row.id)};\n`,
    )
    d1File(STAGING_DB, file)
    writeChunkedContent(row.id, row.content)
    d1File(
      STAGING_DB,
      writeSql(
        `rollback-feature-${row.id}.sql`,
        `UPDATE articles SET featured_image = ${sqlString(row.featured_image)} WHERE id = ${sqlString(row.id)};\n`,
      ),
    )
  }
  console.log(`Rolled back ${rows.length} staging articles`)
}

async function main() {
  if (ROLLBACK) {
    await rollback()
    return
  }
  if (!fs.existsSync(TAR_PATH)) throw new Error(`Tar not found: ${TAR_PATH}`)
  fs.mkdirSync(OUT_DIR, { recursive: true })

  console.log('Indexing tar...')
  const parsed = parseTarIndex(TAR_PATH)
  const index = parsed.index
  const extractDir = parsed.dest
  console.log(`Tar files: ${index.files.length}`)

  console.log('Reading production articles (SELECT only)...')
  const prodArticles = pageArticles(PROD_DB, `id LIKE 'wp-%' AND status = 'published'`)
  console.log(`Published wp articles: ${prodArticles.length}`)

  const urls = new Set()
  for (const article of prodArticles) {
    for (const url of extractWpUploadUrls(article.featured_image)) urls.add(url)
    for (const url of extractWpUploadUrls(article.content)) urls.add(url)
  }
  const overrides = loadOverrides()
  const uniqueAnchors = buildUniqueAnchors([...urls], index)
  const matches = [...urls].map((url) => matchUploadUrl(url, index, { overrides, uniqueAnchors }))

  const report = {
    generatedAt: new Date().toISOString(),
    tar: TAR_PATH,
    articles: prodArticles.length,
    urls: urls.size,
    matched: matches.filter((row) => row.status === 'matched').length,
    ambiguous: matches.filter((row) => row.status === 'ambiguous'),
    review: matches.filter((row) => row.status === 'review'),
    unmatched: matches.filter((row) => row.status === 'unmatched'),
    matches: matches.map((row) => ({
      status: row.status,
      method: row.method || '',
      url: row.url,
      file: row.file?.path || '',
      candidates: row.candidates || [],
    })),
  }
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2))
  console.log(
    `Match summary: ${report.matched}/${report.urls} matched, ${report.ambiguous.length} ambiguous, ${report.review.length} review, ${report.unmatched.length} unmatched`,
  )

  if (!APPLY) {
    console.log(`Dry run only. Report: ${path.join(OUT_DIR, 'report.json')}`)
    return
  }

  const stagingExisting = new Set(d1Json(STAGING_DB, 'SELECT id FROM articles').map((row) => row.id))
  const stagingSlugs = new Set(d1Json(STAGING_DB, 'SELECT slug FROM articles').map((row) => row.slug))
  const copyStatements = []
  let copied = 0
  for (const article of prodArticles) {
    if (stagingExisting.has(article.id)) continue
    if (stagingSlugs.has(article.slug)) {
      console.warn(`Skip slug conflict ${article.slug}`)
      continue
    }
    copyStatements.push(insertArticleSql({ ...article, content: '' }))
    copyStatements.push(...contentStatements(article.id, article.content))
    copyStatements.push(
      `UPDATE articles SET featured_image = ${sqlString(article.featured_image)} WHERE id = ${sqlString(article.id)}`,
    )
    copied += 1
  }
  runStatementBatches(copyStatements, 'copy-articles')
  console.log(`Copied ${copied} missing published wp articles to staging`)

  const ids = prodArticles.map((row) => sqlString(row.id)).join(', ')
  const redirects = ids
    ? d1Json(PROD_DB, `SELECT slug, article_id, created_at FROM article_slug_redirects WHERE article_id IN (${ids})`)
    : []
  runStatementBatches(
    redirects.map(
      (redirect) =>
        `INSERT OR IGNORE INTO article_slug_redirects (slug, article_id, created_at) VALUES (${sqlString(redirect.slug)}, ${sqlString(redirect.article_id)}, ${sqlString(redirect.created_at)})`,
    ),
    'copy-redirects',
  )

  const stagingArticles = pageArticles(STAGING_DB, `id LIKE 'wp-%' AND status = 'published'`)
  fs.writeFileSync(
    path.join(OUT_DIR, 'staging-backup.json'),
    JSON.stringify(
      stagingArticles.map((row) => ({
        id: row.id,
        featured_image: row.featured_image,
        content: row.content,
      })),
    ),
  )

  const urlMap = new Map()
  const uploaded = new Map()
  const manifestPath = path.join(OUT_DIR, 'uploaded.json')
  const already = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {}
  const jobs = []
  for (const match of matches) {
    if (match.status !== 'matched' || !match.file) continue
    const key = r2KeyFor(match.file.hash, match.file.path)
    urlMap.set(match.url, `/media/${key}`)
    if (uploaded.has(match.file.hash)) continue
    uploaded.set(match.file.hash, key)
    jobs.push(match)
  }
  let done = 0
  await mapPool(jobs, 6, async (match) => {
    const key = uploaded.get(match.file.hash)
    if (already[match.file.hash] === key) {
      done += 1
      return
    }
    const extracted = path.join(extractDir, match.file.path)
    const ready = await maybeShrink(extracted, match.file.path)
    await wranglerAsync([
      'r2',
      'object',
      'put',
      `${STAGING_R2}/${key}`,
      `--file=${ready}`,
      '--remote',
      `--content-type=${contentTypeForName(match.file.path)}`,
    ])
    already[match.file.hash] = key
    done += 1
    if (done % 25 === 0 || done === jobs.length) {
      fs.writeFileSync(manifestPath, JSON.stringify(already))
      console.log(`uploaded ${done}/${jobs.length}`)
    }
  })
  fs.writeFileSync(manifestPath, JSON.stringify(already))

  const updateStatements = []
  let updated = 0
  for (const article of stagingArticles) {
    const nextFeatured = rewriteWpUrls(article.featured_image, urlMap)
    const nextContent = rewriteWpUrls(article.content, urlMap)
    if (nextFeatured === article.featured_image && nextContent === article.content) continue
    updateStatements.push(...contentStatements(article.id, nextContent))
    updateStatements.push(
      `UPDATE articles SET featured_image = ${sqlString(nextFeatured)} WHERE id = ${sqlString(article.id)}`,
    )
    updated += 1
  }
  runStatementBatches(updateStatements, 'rewrite-articles')
  console.log(`Updated ${updated} staging articles. Uploaded ${uploaded.size} unique files.`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
