/**
 * Finish staging seed without re-copying articles (authors, settings, ads, quizzes, media, R2).
 * Usage: node scripts/seed-staging-rest.mjs
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PROD_DB = 'thefastestsector'
const STAGING_DB = 'thefastestsector-staging'
const PROD_R2 = 'tfs-images'
const STAGING_R2 = 'tfs-images-staging'
const SINCE = Date.now() - 30 * 86_400_000
const wranglerJs = path.join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js')

function sqlString(value) {
  if (value === null || value === undefined) return 'NULL'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL'
  return `'${String(value).replace(/'/g, "''")}'`
}

function runWrangler(args) {
  const result = spawnSync(process.execPath, [wranglerJs, ...args], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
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

function d1Json(database, command) {
  const out = runWrangler(['d1', 'execute', database, '--remote', '--json', `--command=${command}`])
  const start = out.indexOf('[')
  const parsed = JSON.parse(out.slice(start))
  const block = Array.isArray(parsed) ? parsed[0] : parsed
  return block?.results || []
}

function insertSql(table, rows, columns) {
  if (!rows.length || !columns.length) return []
  return rows.map((row) => {
    const values = columns.map((col) => sqlString(row[col]))
    return `INSERT OR REPLACE INTO ${table} (${columns.join(', ')}) VALUES (${values.join(', ')})`
  })
}

function writeAndRun(database, statements, label, chunkSize = 20) {
  if (!statements.length) {
    console.log(`Skip ${label} (0)`)
    return
  }
  for (let i = 0; i < statements.length; i += chunkSize) {
    const chunk = statements.slice(i, i + chunkSize)
    const tmp = path.join(root, `.seed-staging-rest-${label}-${i}.sql`)
    fs.writeFileSync(tmp, chunk.join(';\n') + ';\n', 'utf8')
    try {
      console.log(`Writing ${label} ${i + 1}-${Math.min(i + chunkSize, statements.length)} / ${statements.length}`)
      d1File(database, tmp)
    } catch (err) {
      if (chunkSize > 1) {
        console.warn(`${label} batch failed; retrying one row at a time`)
        writeAndRun(database, chunk, `${label}-one`, 1)
        continue
      }
      console.warn(`Skipping ${label} #${i + 1}: ${err.message}`)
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
    for (const match of value.matchAll(re)) keys.add(decodeURIComponent(match[1].replace(/\/+$/, '')))
  }
  return keys
}

function copyR2Object(key) {
  const tmp = path.join(os.tmpdir(), `tfs-r2-${createHash('sha1').update(key).digest('hex')}`)
  try {
    runWrangler(['r2', 'object', 'get', `${PROD_R2}/${key}`, `--file=${tmp}`, '--remote'])
    runWrangler(['r2', 'object', 'put', `${STAGING_R2}/${key}`, `--file=${tmp}`, '--remote'])
    return true
  } catch (err) {
    console.warn(`R2 skip ${key}: ${err.message}`)
    return false
  } finally {
    try {
      fs.unlinkSync(tmp)
    } catch {
      // ignore
    }
  }
}

const authors = d1Json(PROD_DB, 'SELECT * FROM authors')
writeAndRun(
  STAGING_DB,
  insertSql('authors', authors, ['id', 'name', 'bio', 'avatar', 'twitter', 'instagram', 'linkedin']),
  'authors',
)

const team = d1Json(PROD_DB, 'SELECT * FROM team_page_members')
writeAndRun(STAGING_DB, insertSql('team_page_members', team, team[0] ? Object.keys(team[0]) : []), 'team')

const media = d1Json(PROD_DB, `SELECT * FROM media WHERE created_at >= ${SINCE}`)
writeAndRun(STAGING_DB, insertSql('media', media, media[0] ? Object.keys(media[0]) : []), 'media')

const settings = d1Json(PROD_DB, 'SELECT * FROM settings')
writeAndRun(STAGING_DB, insertSql('settings', settings, ['id', 'data_json']), 'settings')

const ads = d1Json(PROD_DB, 'SELECT * FROM ads')
writeAndRun(STAGING_DB, insertSql('ads', ads, ads[0] ? Object.keys(ads[0]) : []), 'ads')

const quizzes = d1Json(PROD_DB, 'SELECT * FROM quizzes')
writeAndRun(STAGING_DB, insertSql('quizzes', quizzes, quizzes[0] ? Object.keys(quizzes[0]) : []), 'quizzes', 5)

const games = d1Json(PROD_DB, 'SELECT * FROM games_content')
writeAndRun(STAGING_DB, insertSql('games_content', games, games[0] ? Object.keys(games[0]) : []), 'games')

const seo = d1Json(PROD_DB, 'SELECT * FROM seo_overrides')
writeAndRun(STAGING_DB, insertSql('seo_overrides', seo, seo[0] ? Object.keys(seo[0]) : []), 'seo')

try {
  const schedule = d1Json(PROD_DB, 'SELECT * FROM schedule_snapshot')
  writeAndRun(
    STAGING_DB,
    insertSql('schedule_snapshot', schedule, schedule[0] ? Object.keys(schedule[0]) : []),
    'schedule',
  )
} catch (err) {
  console.warn(`schedule skipped: ${err.message}`)
}

try {
  const standings = d1Json(PROD_DB, 'SELECT * FROM standings_snapshot')
  writeAndRun(
    STAGING_DB,
    insertSql('standings_snapshot', standings, standings[0] ? Object.keys(standings[0]) : []),
    'standings',
  )
} catch (err) {
  console.warn(`standings skipped: ${err.message}`)
}

const stagingArticles = d1Json(STAGING_DB, 'SELECT featured_image, content FROM articles')
const r2Keys = new Set()
for (const row of [...media, ...authors, ...team, ...ads, ...stagingArticles]) {
  for (const key of mediaKeysFromText(row.url || row.avatar || row.image_url || row.html || row.featured_image || row.content)) {
    r2Keys.add(key)
  }
}
console.log(`Copying ${r2Keys.size} R2 objects...`)
let copied = 0
for (const key of r2Keys) {
  if (copyR2Object(key)) copied += 1
}
console.log(`Done. R2 copied ${copied}/${r2Keys.size}`)
