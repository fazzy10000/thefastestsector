#!/usr/bin/env node
/**
 * Restore old WordPress article images onto staging or production from a media export tar,
 * or promote already-restored images from staging to production (--from-staging).
 *
 *   node scripts/restore-wp-media.mjs --target staging --tar C:\path\to\media-export.tar
 *   node scripts/restore-wp-media.mjs --target staging --tar ... --apply
 *   node scripts/restore-wp-media.mjs --target staging --rollback [--run <id>]
 *
 *   node scripts/restore-wp-media.mjs --target prod --tar C:\path\to\media-export.tar
 *   node scripts/restore-wp-media.mjs --target prod --tar ... --apply --confirm-prod
 *   node scripts/restore-wp-media.mjs --target prod --from-staging
 *   node scripts/restore-wp-media.mjs --target prod --from-staging --apply --confirm-prod
 *   node scripts/restore-wp-media.mjs --target prod --rollback --confirm-prod [--run <id>]
 *
 * Dry run is always the default. Production apply/rollback require --confirm-prod.
 */
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  PROD_SOURCE_DB,
  STAGE_TABLE,
  STAGING_SOURCE_DB,
  STAGING_SOURCE_R2,
  assertSelectOnly,
  assertTargetPair,
  buildAtomicSwapSql,
  buildStageContentStatements,
  buildUniqueAnchors,
  buildUploadPlan,
  contentTypeForName,
  extractCacheKey,
  extractWpUploadUrls,
  indexTarFiles,
  isValidWpR2Key,
  matchUploadUrl,
  parseRestoreArgs,
  planFromStaging,
  rewriteWpUrls,
  splitSqlChunks,
  sqlString,
  stageTableCreateSql,
  stageTableDropSql,
  targetPaths,
} from './lib/wp-media-restore.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT_DIR = path.join(root, '.restore-wp-media')
const wranglerJs = path.join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js')
const STAGING_MEDIA_BASE = 'https://staging.thefastestsector.com/media'
const MAX_EDGE = 1600
const SHRINK_OVER = 2 * 1024 * 1024
const CMD_CHUNK_BYTES = 4500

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
  const errors = []
  for (const item of items) {
    const task = Promise.resolve()
      .then(() => worker(item))
      .catch((err) => {
        errors.push({ item, error: err })
      })
    pending.add(task)
    task.finally(() => pending.delete(task))
    if (pending.size >= limit) await Promise.race(pending)
  }
  await Promise.all(pending)
  return errors
}

function parseD1JsonOutput(out) {
  const start = out.indexOf('[')
  if (start < 0) throw new Error(`No JSON from d1 execute: ${out.slice(0, 200)}`)
  const parsed = JSON.parse(out.slice(start))
  const block = Array.isArray(parsed) ? parsed[0] : parsed
  return block?.results || []
}

function d1Select(database, command) {
  const sql = assertSelectOnly(command)
  const out = wrangler(['d1', 'execute', database, '--remote', '--json', `--command=${sql}`])
  return parseD1JsonOutput(out)
}

function d1Write(config, sql) {
  if (config.mode === 'dry-run') {
    throw new Error('Refusing to write D1 during dry-run')
  }
  const target = assertTargetPair(config.target.name, config.target.db, config.target.bucket)
  if (target.name === 'prod' && !config.confirmProd) {
    throw new Error('Refusing to write production D1 without --confirm-prod')
  }
  const out = wrangler([
    'd1',
    'execute',
    target.db,
    '--remote',
    '--yes',
    '--json',
    `--command=${sql}`,
  ])
  return parseD1JsonOutput(out)
}

function printProdTimeTravelBookmark(target) {
  try {
    const out = wrangler(['d1', 'time-travel', 'info', target.db, '--json'])
    const start = out.indexOf('{')
    if (start >= 0) {
      const info = JSON.parse(out.slice(start))
      if (info?.bookmark) {
        console.log(`Production D1 Time Travel bookmark (last-resort full-DB restore): ${info.bookmark}`)
        return
      }
    }
    console.log(`Production D1 Time Travel info:\n${out.trim()}`)
  } catch (err) {
    console.warn(`Could not read D1 Time Travel bookmark: ${err.message}`)
  }
}

function makeRunId() {
  return new Date().toISOString().replace(/[:.]/g, '-')
}

function extractTar(tarPath) {
  const stat = fs.statSync(tarPath)
  const key = extractCacheKey(tarPath, stat)
  const dest = path.join(OUT_DIR, 'extract', key)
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

async function maybeShrink(filePath, name, { requireSharp }) {
  const stat = fs.statSync(filePath)
  if (stat.size <= SHRINK_OVER) return filePath
  let sharp
  try {
    sharp = (await import('sharp')).default
  } catch {
    if (requireSharp) {
      throw new Error(`sharp is required on production to shrink oversized file: ${name}`)
    }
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
    const chunk = d1Select(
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

function copyMissingArticlesToStaging(config, prodArticles) {
  const stagingExisting = new Set(d1Select(config.target.db, 'SELECT id FROM articles').map((row) => row.id))
  const stagingSlugs = new Set(d1Select(config.target.db, 'SELECT slug FROM articles').map((row) => row.slug))
  let copied = 0
  for (const article of prodArticles) {
    if (stagingExisting.has(article.id)) continue
    if (stagingSlugs.has(article.slug)) {
      console.warn(`Skip slug conflict ${article.slug}`)
      continue
    }
    d1Write(config, insertArticleSql({ ...article, content: '' }))
    for (const chunk of splitSqlChunks(article.content, CMD_CHUNK_BYTES)) {
      d1Write(
        config,
        `UPDATE articles SET content = content || ${sqlString(chunk)} WHERE id = ${sqlString(article.id)}`,
      )
    }
    copied += 1
  }
  console.log(`Copied ${copied} missing published wp articles to staging`)

  const ids = prodArticles.map((row) => sqlString(row.id)).join(', ')
  const redirects = ids
    ? d1Select(
        PROD_SOURCE_DB,
        `SELECT slug, article_id, created_at FROM article_slug_redirects WHERE article_id IN (${ids})`,
      )
    : []
  for (const redirect of redirects) {
    d1Write(
      config,
      `INSERT OR IGNORE INTO article_slug_redirects (slug, article_id, created_at) VALUES (${sqlString(redirect.slug)}, ${sqlString(redirect.article_id)}, ${sqlString(redirect.created_at)})`,
    )
  }
}

function atomicSwapArticle(config, {
  id,
  nextContent,
  nextFeatured,
  expectedUpdatedAt,
  expectedFeatured,
  expectedOldContentBytes,
}) {
  const text = String(nextContent || '')
  const expectedNewContentBytes = Buffer.byteLength(text, 'utf8')
  for (const stmt of buildStageContentStatements(id, text, CMD_CHUNK_BYTES)) {
    d1Write(config, stmt)
  }
  const swapSql = buildAtomicSwapSql({
    id,
    nextFeatured,
    expectedUpdatedAt,
    expectedFeatured,
    expectedOldContentBytes,
    expectedNewContentBytes,
  })
  const returned = d1Write(config, swapSql)
  d1Write(config, `DELETE FROM ${STAGE_TABLE} WHERE article_id = ${sqlString(id)}`)
  return returned.length > 0
}

function backupAndSwap(config, plannedUpdates, sourceMeta, uploadedCount) {
  const { target } = config
  if (!plannedUpdates.length) {
    console.log(`No ${target.name} articles needed updates. Skipping backup and D1 writes.`)
    return
  }

  const runId = makeRunId()
  const runPaths = targetPaths(OUT_DIR, target.name, runId)
  fs.mkdirSync(runPaths.runDir, { recursive: true })
  fs.writeFileSync(
    runPaths.backupPath,
    JSON.stringify(
      {
        runId,
        createdAt: new Date().toISOString(),
        target: target.name,
        db: target.db,
        bucket: target.bucket,
        ...sourceMeta,
        articles: plannedUpdates.map((item) => ({
          id: item.id,
          updated_at: item.updated_at,
          before: item.before,
          after: {
            featured_image: item.after.featured_image,
            content_bytes: item.after.content_bytes,
          },
        })),
      },
      null,
      2,
    ),
  )
  console.log(`Saved backup (${plannedUpdates.length} articles): ${runPaths.backupPath}`)

  d1Write(config, stageTableCreateSql())
  let updated = 0
  const conflicts = []
  try {
    for (const item of plannedUpdates) {
      const ok = atomicSwapArticle(config, {
        id: item.id,
        nextContent: item.after.content,
        nextFeatured: item.after.featured_image,
        expectedUpdatedAt: item.updated_at,
        expectedFeatured: item.before.featured_image,
        expectedOldContentBytes: item.before.content_bytes,
      })
      if (ok) updated += 1
      else conflicts.push(item.id)
    }
  } finally {
    d1Write(config, stageTableDropSql())
  }

  console.log(
    `Updated ${updated}/${plannedUpdates.length} ${target.name} articles. Synced ${uploadedCount} unique files to ${target.bucket}.`,
  )
  if (conflicts.length) {
    console.warn(`Skipped ${conflicts.length} concurrently modified articles: ${conflicts.join(', ')}`)
  }
  if (target.name === 'prod') {
    console.log(
      'Reminder: purge Cloudflare cache (articles & sitemap tags or zone cache) so visitors see restored /media/images/wp/... URLs immediately.',
    )
  }
}

function resolveRollbackBackup(config) {
  const paths = targetPaths(OUT_DIR, config.target.name, config.runId)
  if (config.runId) {
    if (!fs.existsSync(paths.backupPath)) {
      throw new Error(`Backup not found for run "${config.runId}": ${paths.backupPath}`)
    }
    return { file: paths.backupPath, legacy: false }
  }
  if (fs.existsSync(paths.runsDir)) {
    const runs = fs
      .readdirSync(paths.runsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
      .reverse()
    for (const runId of runs) {
      const candidate = path.join(paths.runsDir, runId, 'backup.json')
      if (fs.existsSync(candidate)) return { file: candidate, legacy: false }
    }
  }
  if (paths.legacyStagingBackupPath && fs.existsSync(paths.legacyStagingBackupPath)) {
    return { file: paths.legacyStagingBackupPath, legacy: true }
  }
  throw new Error(`No backup found for target "${config.target.name}" in ${paths.runsDir}`)
}

async function rollback(config) {
  const { file, legacy } = resolveRollbackBackup(config)
  console.log(`Rolling back from backup: ${file}`)
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
  const rows = Array.isArray(parsed) ? parsed : parsed.articles || []

  d1Write(config, stageTableCreateSql())
  let restored = 0
  const conflicts = []
  try {
    for (const row of rows) {
      const ok = legacy
        ? atomicSwapArticle(config, {
            id: row.id,
            nextContent: row.content,
            nextFeatured: row.featured_image,
            expectedUpdatedAt: null,
            expectedFeatured: undefined,
            expectedOldContentBytes: null,
          })
        : atomicSwapArticle(config, {
            id: row.id,
            nextContent: row.before.content,
            nextFeatured: row.before.featured_image,
            expectedUpdatedAt: row.updated_at,
            expectedFeatured: row.after.featured_image,
            expectedOldContentBytes: row.after.content_bytes,
          })
      if (ok) restored += 1
      else conflicts.push(row.id)
    }
  } finally {
    d1Write(config, stageTableDropSql())
  }

  console.log(`Rolled back ${restored}/${rows.length} ${config.target.name} articles.`)
  if (conflicts.length) {
    console.warn(`Skipped ${conflicts.length} modified/conflicting articles: ${conflicts.join(', ')}`)
  }
  if (config.target.name === 'prod') {
    console.log(
      'Reminder: purge Cloudflare cache (articles & sitemap tags or zone cache) so visitors see rolled-back URLs immediately.',
    )
  }
}

async function checkStagingMediaExists(keys) {
  const missing = []
  let checked = 0
  const errors = await mapPool(keys, 12, async (key) => {
    const url = `${STAGING_MEDIA_BASE}/${key.split('/').map(encodeURIComponent).join('/')}`
    const res = await fetch(url, { method: 'HEAD' })
    if (!res.ok) missing.push({ key, status: res.status })
    checked += 1
    if (checked % 100 === 0 || checked === keys.length) {
      console.log(`verified ${checked}/${keys.length} staging R2 objects`)
    }
  })
  for (const err of errors) {
    missing.push({ key: err.item, error: err.error?.message || String(err.error) })
  }
  return missing
}

async function runFromStaging(config) {
  const { target } = config
  const paths = targetPaths(OUT_DIR, target.name)
  fs.mkdirSync(paths.targetDir, { recursive: true })

  console.log(`Reading published wp articles from ${PROD_SOURCE_DB} (SELECT only)...`)
  const prodArticles = pageArticles(PROD_SOURCE_DB, `id LIKE 'wp-%' AND status = 'published'`)
  console.log(`Production published wp articles: ${prodArticles.length}`)

  console.log(`Reading wp articles from ${STAGING_SOURCE_DB} (SELECT only)...`)
  const stagingArticles = pageArticles(STAGING_SOURCE_DB, `id LIKE 'wp-%'`)
  console.log(`Staging wp articles: ${stagingArticles.length}`)

  const plan = planFromStaging(prodArticles, stagingArticles)
  const { categories } = plan

  console.log(
    `Staging promote plan: clean=${categories.clean.length}, cleanPartial=${categories.cleanPartial.length}, ` +
      `nothingToDo=${categories.nothingToDo.length}, missingOnStaging=${categories.missingOnStaging.length}, ` +
      `notRestoredOnStaging=${categories.notRestoredOnStaging.length}, textDiffers=${categories.textDiffers.length}, ` +
      `featuredDiffers=${categories.featuredDiffers.length}, mappingConflict=${categories.mappingConflict.length}, ` +
      `uniqueR2Keys=${plan.r2Keys.length}`,
  )

  let missingObjects = []
  if (!config.apply) {
    console.log(`Checking ${plan.r2Keys.length} R2 objects on ${STAGING_MEDIA_BASE}...`)
    missingObjects = await checkStagingMediaExists(plan.r2Keys)
  }

  const report = {
    generatedAt: new Date().toISOString(),
    source: 'staging',
    sourceDb: STAGING_SOURCE_DB,
    sourceBucket: STAGING_SOURCE_R2,
    target: target.name,
    db: target.db,
    bucket: target.bucket,
    prodArticles: prodArticles.length,
    stagingArticles: stagingArticles.length,
    plannedCount: plan.plannedUpdates.length,
    uniqueR2Keys: plan.r2Keys.length,
    skippedFixableByCleanMap: plan.skippedFixableByCleanMap,
    counts: {
      clean: categories.clean.length,
      cleanPartial: categories.cleanPartial.length,
      nothingToDo: categories.nothingToDo.length,
      missingOnStaging: categories.missingOnStaging.length,
      notRestoredOnStaging: categories.notRestoredOnStaging.length,
      textDiffers: categories.textDiffers.length,
      featuredDiffers: categories.featuredDiffers.length,
      mappingConflict: categories.mappingConflict.length,
      missingStagingObjects: missingObjects.length,
    },
    missingStagingObjects: missingObjects,
    categories,
  }
  fs.writeFileSync(paths.reportPath, JSON.stringify(report, null, 2))

  if (!config.apply) {
    console.log(
      `Dry run only. Missing staging R2 objects: ${missingObjects.length}. Report: ${paths.reportPath}`,
    )
    return
  }

  printProdTimeTravelBookmark(target)

  const already = fs.existsSync(paths.uploadedPath)
    ? JSON.parse(fs.readFileSync(paths.uploadedPath, 'utf8'))
    : {}
  const cacheDir = path.join(paths.targetDir, 'staging-r2-cache')
  fs.mkdirSync(cacheDir, { recursive: true })

  const keysByHash = new Map()
  for (const key of plan.r2Keys) {
    const hash = key.slice('images/wp/'.length, 'images/wp/'.length + 12)
    if (!keysByHash.has(hash)) keysByHash.set(hash, [])
    keysByHash.get(hash).push(key)
  }

  let done = 0
  let errors = []
  try {
    errors = await mapPool(plan.r2Keys, 6, async (key) => {
      if (!isValidWpR2Key(key)) throw new Error(`Invalid R2 key: ${key}`)
      const manifestKey = `staging:${key}`
      if (already[manifestKey] === key) {
        done += 1
        return
      }
      const localFile = path.join(cacheDir, path.basename(key))
      try {
        await wranglerAsync([
          'r2',
          'object',
          'get',
          `${STAGING_SOURCE_R2}/${key}`,
          '--remote',
          `--file=${localFile}`,
        ])
      } catch (err) {
        const msg = err?.message || String(err)
        if (!/does not exist/i.test(msg)) throw err
        // Fallback for PR #18's duplicate-hash staging bug: fetch sibling object with the same SHA-256 prefix
        const hash = key.slice('images/wp/'.length, 'images/wp/'.length + 12)
        const siblings = (keysByHash.get(hash) || []).filter((k) => k !== key)
        let recovered = false
        for (const sibling of siblings) {
          const cachedSibling = path.join(cacheDir, path.basename(sibling))
          if (fs.existsSync(cachedSibling)) {
            fs.copyFileSync(cachedSibling, localFile)
            recovered = true
            break
          }
          try {
            await wranglerAsync([
              'r2',
              'object',
              'get',
              `${STAGING_SOURCE_R2}/${sibling}`,
              '--remote',
              `--file=${localFile}`,
            ])
            recovered = true
            break
          } catch {
            // Try next sibling
          }
        }
        if (!recovered) throw err
        console.log(`recovered duplicate-hash key ${key} from same-hash sibling in ${STAGING_SOURCE_R2}`)
      }
      const ready = await maybeShrink(localFile, key, { requireSharp: target.requireSharp })
      await wranglerAsync([
        'r2',
        'object',
        'put',
        `${target.bucket}/${key}`,
        `--file=${ready}`,
        '--remote',
        `--content-type=${contentTypeForName(key)}`,
      ])
      already[manifestKey] = key
      done += 1
      if (done % 25 === 0 || done === plan.r2Keys.length) {
        fs.writeFileSync(paths.uploadedPath, JSON.stringify(already, null, 2))
        console.log(`copied ${done}/${plan.r2Keys.length} R2 objects to ${target.bucket}`)
      }
    })
  } finally {
    fs.writeFileSync(paths.uploadedPath, JSON.stringify(already, null, 2))
  }

  if (errors.length) {
    const sample = errors
      .slice(0, 5)
      .map((e) => `${e.item}: ${e.error?.message || e.error}`)
      .join('; ')
    throw new Error(
      `Aborting before D1 writes: ${errors.length} R2 object copy error(s). First errors: ${sample}`,
    )
  }

  backupAndSwap(
    config,
    plan.plannedUpdates,
    { source: 'staging', sourceDb: STAGING_SOURCE_DB, sourceBucket: STAGING_SOURCE_R2 },
    plan.r2Keys.length,
  )
}

async function runFromTar(config) {
  const { target } = config
  if (!fs.existsSync(config.tarPath)) {
    throw new Error(`Tar not found: ${config.tarPath}`)
  }

  const paths = targetPaths(OUT_DIR, target.name)
  fs.mkdirSync(paths.targetDir, { recursive: true })

  console.log('Indexing tar...')
  const parsed = parseTarIndex(config.tarPath)
  const index = parsed.index
  const extractDir = parsed.dest
  console.log(`Tar files: ${index.files.length}`)

  console.log(`Reading published wp articles from ${PROD_SOURCE_DB} (SELECT only)...`)
  const sourceArticles = pageArticles(PROD_SOURCE_DB, `id LIKE 'wp-%' AND status = 'published'`)
  console.log(`Published wp articles: ${sourceArticles.length}`)

  const urls = new Set()
  for (const article of sourceArticles) {
    for (const url of extractWpUploadUrls(article.featured_image)) urls.add(url)
    for (const url of extractWpUploadUrls(article.content)) urls.add(url)
  }
  const overrides = loadOverrides()
  const uniqueAnchors = buildUniqueAnchors([...urls], index)
  const matches = [...urls].map((url) => matchUploadUrl(url, index, { overrides, uniqueAnchors }))

  const report = {
    generatedAt: new Date().toISOString(),
    source: 'tar',
    target: target.name,
    db: target.db,
    bucket: target.bucket,
    tar: config.tarPath,
    articles: sourceArticles.length,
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
  fs.writeFileSync(paths.reportPath, JSON.stringify(report, null, 2))
  console.log(
    `Match summary: ${report.matched}/${report.urls} matched, ${report.ambiguous.length} ambiguous, ${report.review.length} review, ${report.unmatched.length} unmatched`,
  )

  if (!config.apply) {
    console.log(`Dry run only. Report: ${paths.reportPath}`)
    return
  }

  if (target.name === 'prod') {
    printProdTimeTravelBookmark(target)
  }

  if (target.copyFromProd) {
    copyMissingArticlesToStaging(config, sourceArticles)
  }

  const targetArticles = target.copyFromProd
    ? pageArticles(target.db, `id LIKE 'wp-%' AND status = 'published'`)
    : sourceArticles

  const { urlMap, jobs } = buildUploadPlan(matches)
  const already = fs.existsSync(paths.uploadedPath)
    ? JSON.parse(fs.readFileSync(paths.uploadedPath, 'utf8'))
    : {}

  let done = 0
  let errors = []
  try {
    errors = await mapPool(jobs, 6, async (job) => {
      if (already[job.hash] === job.key) {
        done += 1
        return
      }
      const extracted = path.join(extractDir, job.file.path)
      const ready = await maybeShrink(extracted, job.file.path, { requireSharp: target.requireSharp })
      await wranglerAsync([
        'r2',
        'object',
        'put',
        `${target.bucket}/${job.key}`,
        `--file=${ready}`,
        '--remote',
        `--content-type=${contentTypeForName(job.file.path)}`,
      ])
      already[job.hash] = job.key
      done += 1
      if (done % 25 === 0 || done === jobs.length) {
        fs.writeFileSync(paths.uploadedPath, JSON.stringify(already, null, 2))
        console.log(`uploaded ${done}/${jobs.length} to ${target.bucket}`)
      }
    })
  } finally {
    fs.writeFileSync(paths.uploadedPath, JSON.stringify(already, null, 2))
  }

  if (errors.length) {
    const sample = errors
      .slice(0, 5)
      .map((e) => `${e.item.key}: ${e.error?.message || e.error}`)
      .join('; ')
    throw new Error(
      `Aborting before D1 writes: ${errors.length} R2 upload error(s). First errors: ${sample}`,
    )
  }

  const plannedUpdates = []
  for (const article of targetArticles) {
    const nextFeatured = rewriteWpUrls(article.featured_image, urlMap)
    const nextContent = rewriteWpUrls(article.content, urlMap)
    if (nextFeatured === article.featured_image && nextContent === article.content) continue
    plannedUpdates.push({
      id: article.id,
      updated_at: article.updated_at,
      before: {
        featured_image: article.featured_image,
        content: article.content,
        content_bytes: Buffer.byteLength(String(article.content || ''), 'utf8'),
      },
      after: {
        featured_image: nextFeatured,
        content: nextContent,
        content_bytes: Buffer.byteLength(String(nextContent || ''), 'utf8'),
      },
    })
  }

  backupAndSwap(config, plannedUpdates, { source: 'tar', tar: config.tarPath }, jobs.length)
}

async function main() {
  const config = parseRestoreArgs(process.argv.slice(2), process.env)
  const { target } = config
  assertTargetPair(target.name, target.db, target.bucket)

  const sourceLabel = config.rollback ? 'backup' : config.fromStaging ? 'staging' : 'tar'
  console.log(
    `WP Media Restore | target=${target.name} | source=${sourceLabel} | db=${target.db} | r2=${target.bucket} | mode=${config.mode}`,
  )

  if (config.rollback) {
    await rollback(config)
    return
  }

  if (config.fromStaging) {
    await runFromStaging(config)
    return
  }

  await runFromTar(config)
}

main().catch((err) => {
  console.error(err.message || err)
  process.exit(1)
})
