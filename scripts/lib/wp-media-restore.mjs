/**
 * Match old WordPress upload URLs to files in a media-export tar,
 * plus target validation, CLI parsing, and atomic SQL builders.
 * Pure helpers: no network, no D1, no R2.
 */
import path from 'node:path'

export const WP_UPLOAD_RE =
  /(?:https?:)?\/\/(?:i[0-2]\.wp\.com\/)?(?:www\.)?(?:thefastestsectorcom\.wpcomstaging\.com|thefastestsector\.com)\/wp-content\/uploads\/[^\s"'<>)\\,?#&]+/gi

export const PROD_SOURCE_DB = 'thefastestsector'
export const STAGE_TABLE = '_wp_media_restore_stage'

export const TARGETS = Object.freeze({
  staging: Object.freeze({
    name: 'staging',
    db: 'thefastestsector-staging',
    bucket: 'tfs-images-staging',
    copyFromProd: true,
    requireSharp: false,
  }),
  prod: Object.freeze({
    name: 'prod',
    db: 'thefastestsector',
    bucket: 'tfs-images',
    copyFromProd: false,
    requireSharp: true,
  }),
})

const HASH_PREFIX_RE = /^[0-9a-f]{5}-/i
const SIZE_SUFFIX_RE = /(?:-e\d{10,})?(?:-\d+x\d+(?:-\d+)?|-scaled(?:-\d+)?)(?=\.[^.]+$)/i
const REEXPORT_MONTH = '2026/12'
const REEXPORT_FROM = '2025/11'

export function resolveTarget(name) {
  const key = String(name || '').trim().toLowerCase()
  if (key === 'staging') return TARGETS.staging
  if (key === 'prod') return TARGETS.prod
  throw new Error(`Invalid --target "${name || ''}". Expected "staging" or "prod".`)
}

export function assertTargetPair(targetName, database, bucket) {
  const target = resolveTarget(targetName)
  if (database !== target.db || bucket !== target.bucket) {
    throw new Error(
      `Target mismatch for ${target.name}: expected (${target.db}, ${target.bucket}), got (${database}, ${bucket})`,
    )
  }
  return target
}

export function parseRestoreArgs(argv, env = {}) {
  let targetName = null
  let tarPath = null
  let runId = null
  let apply = false
  let rollback = false
  let confirmProd = false

  const takeValue = (flag, inlineValue, args, index) => {
    if (inlineValue !== undefined) {
      if (!inlineValue) throw new Error(`Missing value for ${flag}`)
      return { value: inlineValue, nextIndex: index }
    }
    const next = args[index + 1]
    if (!next || next.startsWith('--')) throw new Error(`Missing value for ${flag}`)
    return { value: next, nextIndex: index + 1 }
  }

  for (let i = 0; i < argv.length; i += 1) {
    const raw = String(argv[i] || '')
    const eq = raw.indexOf('=')
    const flag = eq >= 0 ? raw.slice(0, eq) : raw
    const inlineValue = eq >= 0 ? raw.slice(eq + 1) : undefined

    if (flag === '--target') {
      const taken = takeValue(flag, inlineValue, argv, i)
      targetName = taken.value
      i = taken.nextIndex
    } else if (flag === '--tar') {
      const taken = takeValue(flag, inlineValue, argv, i)
      tarPath = taken.value
      i = taken.nextIndex
    } else if (flag === '--run') {
      const taken = takeValue(flag, inlineValue, argv, i)
      runId = taken.value
      i = taken.nextIndex
    } else if (flag === '--apply' && inlineValue === undefined) {
      apply = true
    } else if (flag === '--rollback' && inlineValue === undefined) {
      rollback = true
    } else if (flag === '--confirm-prod' && inlineValue === undefined) {
      confirmProd = true
    } else {
      throw new Error(`Unknown argument: ${raw}`)
    }
  }

  if (!targetName) {
    throw new Error('Missing required --target <staging|prod> flag.')
  }
  const target = resolveTarget(targetName)

  if (apply && rollback) {
    throw new Error('Cannot combine --apply and --rollback.')
  }
  if (runId && !rollback) {
    throw new Error('--run can only be used with --rollback.')
  }

  const mode = rollback ? 'rollback' : apply ? 'apply' : 'dry-run'

  if (target.name === 'prod' && mode !== 'dry-run' && !confirmProd) {
    throw new Error(`Refusing to run --${mode} on prod without --confirm-prod.`)
  }

  const resolvedTar = tarPath || env.WP_MEDIA_TAR || ''
  if (mode !== 'rollback' && !resolvedTar) {
    throw new Error('Missing media export tar path. Pass --tar <path> or set WP_MEDIA_TAR.')
  }

  return Object.freeze({
    target,
    mode,
    apply,
    rollback,
    confirmProd,
    tarPath: resolvedTar || null,
    runId: runId || null,
  })
}

export function targetPaths(outDir, targetName, runId = null) {
  const target = resolveTarget(targetName)
  const targetDir = path.join(outDir, target.name)
  const runsDir = path.join(targetDir, 'runs')
  const runDir = runId ? path.join(runsDir, runId) : null
  return {
    outDir,
    targetDir,
    runsDir,
    runDir,
    reportPath: path.join(targetDir, 'report.json'),
    uploadedPath: path.join(targetDir, 'uploaded.json'),
    backupPath: runDir ? path.join(runDir, 'backup.json') : null,
    legacyStagingBackupPath:
      target.name === 'staging' ? path.join(outDir, 'staging-backup.json') : null,
  }
}

export function extractCacheKey(tarPath, stat) {
  const base = path
    .basename(String(tarPath || 'media.tar'))
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 80)
  const size = Number(stat?.size) || 0
  const mtime = Math.trunc(Number(stat?.mtimeMs) || 0)
  return `${base}-${size}-${mtime}`
}

export function decodeSafe(value) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export function basenameOf(value) {
  return decodeSafe(String(value || ''))
    .split('?')[0]
    .split('#')[0]
    .split('/')
    .pop()
    .normalize('NFC')
}

export function stripHashPrefix(name) {
  return String(name || '').replace(HASH_PREFIX_RE, '')
}

export function stripSizeSuffix(name) {
  return String(name || '').replace(SIZE_SUFFIX_RE, '')
}

export function normalizeName(name) {
  return stripHashPrefix(basenameOf(name))
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, '-')
}

export function uploadPathFromUrl(url) {
  const raw = decodeSafe(String(url || '').replace(/&amp;/g, '&'))
  const marker = '/wp-content/uploads/'
  const index = raw.toLowerCase().indexOf(marker)
  if (index < 0) return null
  return raw.slice(index + marker.length).split('?')[0].split('#')[0]
}

export function monthOfUploadPath(uploadPath) {
  const match = String(uploadPath || '').match(/^(\d{4}\/\d{2})\//)
  return match ? match[1] : ''
}

export function extractWpUploadUrls(text) {
  const source = String(text || '').replace(/&amp;/g, '&')
  return [...source.matchAll(WP_UPLOAD_RE)].map((match) => match[0])
}

export function contentTypeForName(name) {
  const ext = basenameOf(name).split('.').pop()?.toLowerCase()
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg'
  if (ext === 'png') return 'image/png'
  if (ext === 'gif') return 'image/gif'
  if (ext === 'webp') return 'image/webp'
  if (ext === 'avif') return 'image/avif'
  if (ext === 'svg') return 'image/svg+xml'
  return 'application/octet-stream'
}

export function r2KeyFor(hash, name) {
  const safe = basenameOf(name)
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+/, '')
  return `images/wp/${String(hash).slice(0, 12)}-${safe || 'image'}`
}

export function buildUploadPlan(matches) {
  const urlMap = new Map()
  const hashToKey = new Map()
  const jobs = []
  for (const match of matches) {
    if (match.status !== 'matched' || !match.file) continue
    let key = hashToKey.get(match.file.hash)
    if (!key) {
      key = r2KeyFor(match.file.hash, match.file.path)
      hashToKey.set(match.file.hash, key)
      jobs.push({ hash: match.file.hash, key, file: match.file })
    }
    urlMap.set(match.url, `/media/${key}`)
  }
  return { urlMap, hashToKey, jobs }
}

export function indexTarFiles(files) {
  const byPath = new Map()
  const byHash = new Map()
  for (const file of files) {
    const filePath = String(file.path || '').replace(/^\.\//, '')
    const entry = { ...file, path: filePath }
    byPath.set(filePath.toLowerCase(), entry)
    if (!byHash.has(entry.hash)) byHash.set(entry.hash, [])
    byHash.get(entry.hash).push(entry)
  }
  return { files: [...byPath.values()], byPath, byHash }
}

function uniqueByHash(entries) {
  const seen = new Map()
  for (const entry of entries) {
    if (!seen.has(entry.hash)) seen.set(entry.hash, entry)
  }
  return [...seen.values()]
}

function namesFor(file) {
  const base = basenameOf(file.path)
  const stripped = stripHashPrefix(base)
  return {
    exact: stripped.toLowerCase(),
    normalized: normalizeName(stripped),
    sized: normalizeName(stripSizeSuffix(stripped)),
    stem: normalizeName(stripSizeSuffix(stripped)).replace(/\.[^.]+$/, ''),
  }
}

function poolForMonth(files, month) {
  if (!month) return files
  return files.filter((file) => {
    const fileMonth = monthOfUploadPath(file.path)
    if (fileMonth === month) return true
    return month >= REEXPORT_FROM && fileMonth === REEXPORT_MONTH
  })
}

function candidatesBy(files, predicate) {
  return uniqueByHash(files.filter(predicate))
}

function tarOrderPick(candidates, month, uniqueAnchors) {
  if (candidates.length <= 1) return candidates[0] || null
  if (!uniqueAnchors.length) return null
  const nearestMonth = (index) => {
    let best = uniqueAnchors[0]
    let bestDist = Math.abs(best.index - index)
    for (const anchor of uniqueAnchors) {
      const dist = Math.abs(anchor.index - index)
      if (dist < bestDist) {
        best = anchor
        bestDist = dist
      }
    }
    return best.month
  }
  const inMonth = candidates.filter((file) => nearestMonth(file.index) === month)
  return inMonth.length === 1 ? inMonth[0] : null
}

export function matchUploadUrl(url, index, options = {}) {
  const overrides = options.overrides || {}
  const uniqueAnchors = options.uniqueAnchors || []
  const uploadPath = uploadPathFromUrl(url)
  if (!uploadPath) return { status: 'ignored', url }

  if (overrides[url] || overrides[uploadPath]) {
    const chosen = overrides[url] || overrides[uploadPath]
    const file = index.byPath.get(String(chosen).toLowerCase())
    if (!file) return { status: 'unmatched', url, uploadPath, reason: 'override-missing' }
    return { status: 'matched', url, uploadPath, method: 'override', file }
  }

  const exact = index.byPath.get(uploadPath.toLowerCase())
  if (exact) return { status: 'matched', url, uploadPath, method: 'exact-path', file: exact }

  const month = monthOfUploadPath(uploadPath)
  const pool = poolForMonth(index.files, month)
  const wantedBase = stripHashPrefix(basenameOf(uploadPath)).toLowerCase()
  const wantedNorm = normalizeName(uploadPath)
  const wantedSized = normalizeName(stripSizeSuffix(basenameOf(uploadPath)))
  const wantedStem = wantedSized.replace(/\.[^.]+$/, '')
  const wantedExt = wantedBase.split('.').pop()

  const attempts = [
    ['name', (file) => namesFor(file).exact === wantedBase],
    ['normalized', (file) => namesFor(file).normalized === wantedNorm],
    ['size-variant', (file) => namesFor(file).sized === wantedSized],
  ]

  for (const [method, predicate] of attempts) {
    const found = candidatesBy(pool, predicate)
    if (found.length === 1) {
      return { status: 'matched', url, uploadPath, method, file: found[0] }
    }
    if (found.length > 1) {
      const picked = tarOrderPick(found, month, uniqueAnchors)
      if (picked) return { status: 'matched', url, uploadPath, method: `${method}-tar-order`, file: picked }
      return {
        status: 'ambiguous',
        url,
        uploadPath,
        method,
        candidates: found.map((file) => file.path),
      }
    }
  }

  const otherExt = candidatesBy(
    pool,
    (file) => namesFor(file).stem === wantedStem && namesFor(file).exact.split('.').pop() !== wantedExt,
  )
  if (otherExt.length) {
    return {
      status: 'review',
      url,
      uploadPath,
      method: 'other-extension',
      candidates: otherExt.map((file) => file.path),
    }
  }

  return { status: 'unmatched', url, uploadPath }
}

export function buildUniqueAnchors(urls, index) {
  const anchors = []
  for (const url of urls) {
    const uploadPath = uploadPathFromUrl(url)
    if (!uploadPath) continue
    const month = monthOfUploadPath(uploadPath)
    const first = matchUploadUrl(url, index, { uniqueAnchors: [] })
    if (first.status === 'matched' && first.file && typeof first.file.index === 'number') {
      anchors.push({ month, index: first.file.index, path: first.file.path })
    }
  }
  return anchors
}

export function rewriteWpUrls(text, urlMap) {
  let next = String(text || '')
  const entries = [...urlMap.entries()].sort((a, b) => b[0].length - a[0].length)
  for (const [from, to] of entries) {
    if (!from || !to) continue
    next = next.split(from).join(to)
    const encoded = from.replace(/&/g, '&amp;')
    if (encoded !== from) next = next.split(encoded).join(to)
  }
  next = next.replace(/\s(?:srcset|sizes)=(["'])[\s\S]*?\1/gi, (attr) => {
    return /\/media\/images\/wp\//.test(attr) && !/wp-content\/uploads/.test(attr) ? '' : attr
  })
  return next
}

export function assertSelectOnly(sql) {
  const trimmed = String(sql || '').trim()
  if (!/^select\b/i.test(trimmed) || /;/.test(trimmed.replace(/;+\s*$/, ''))) {
    throw new Error('Read queries must be a single SELECT')
  }
  return trimmed
}

export function sqlString(value) {
  if (value === null || value === undefined) return 'NULL'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL'
  return `'${String(value).replace(/'/g, "''")}'`
}

/**
 * Split text into chunks whose SQL-quoted UTF-8 byte length never exceeds maxSqlBytes,
 * without splitting surrogate pairs (emoji / astral code points).
 */
export function splitSqlChunks(text, maxSqlBytes = 4500) {
  const str = String(text || '')
  if (!str) return []
  const chunks = []
  let current = ''
  let currentBytes = 2 // surrounding single quotes
  for (const ch of str) {
    const quoted = ch === "'" ? "''" : ch
    const chBytes = Buffer.byteLength(quoted, 'utf8')
    if (current && currentBytes + chBytes > maxSqlBytes) {
      chunks.push(current)
      current = ch
      currentBytes = 2 + chBytes
    } else {
      current += ch
      currentBytes += chBytes
    }
  }
  if (current) chunks.push(current)
  return chunks
}

export function stageTableCreateSql() {
  return `CREATE TABLE IF NOT EXISTS ${STAGE_TABLE} (article_id TEXT PRIMARY KEY, content TEXT NOT NULL, expected_bytes INTEGER NOT NULL)`
}

export function stageTableDropSql() {
  return `DROP TABLE IF EXISTS ${STAGE_TABLE}`
}

export function buildStageContentStatements(articleId, content, maxSqlBytes = 4500) {
  const text = String(content || '')
  const expectedBytes = Buffer.byteLength(text, 'utf8')
  const statements = [
    `INSERT OR REPLACE INTO ${STAGE_TABLE} (article_id, content, expected_bytes) VALUES (${sqlString(articleId)}, '', ${expectedBytes})`,
  ]
  for (const chunk of splitSqlChunks(text, maxSqlBytes)) {
    statements.push(
      `UPDATE ${STAGE_TABLE} SET content = content || ${sqlString(chunk)} WHERE article_id = ${sqlString(articleId)}`,
    )
  }
  return statements
}

export function buildAtomicSwapSql({
  id,
  nextFeatured,
  expectedUpdatedAt,
  expectedFeatured,
  expectedOldContentBytes,
  expectedNewContentBytes,
}) {
  const guards = [`id = ${sqlString(id)}`]
  if (expectedUpdatedAt !== null && expectedUpdatedAt !== undefined) {
    guards.push(`updated_at = ${sqlString(expectedUpdatedAt)}`)
  }
  if (expectedFeatured !== undefined) {
    guards.push(`COALESCE(featured_image, '') = COALESCE(${sqlString(expectedFeatured)}, '')`)
  }
  if (expectedOldContentBytes !== null && expectedOldContentBytes !== undefined) {
    guards.push(`LENGTH(CAST(COALESCE(content, '') AS BLOB)) = ${sqlString(expectedOldContentBytes)}`)
  }
  guards.push(
    `EXISTS (SELECT 1 FROM ${STAGE_TABLE} WHERE article_id = ${sqlString(id)} AND LENGTH(CAST(content AS BLOB)) = ${sqlString(expectedNewContentBytes)})`,
  )
  return (
    `UPDATE articles ` +
    `SET content = (SELECT content FROM ${STAGE_TABLE} WHERE article_id = ${sqlString(id)}), ` +
    `featured_image = ${sqlString(nextFeatured)} ` +
    `WHERE ${guards.join(' AND ')} ` +
    `RETURNING id`
  )
}
