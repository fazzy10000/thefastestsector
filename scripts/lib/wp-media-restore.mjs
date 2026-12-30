/**
 * Match old WordPress upload URLs to files in a media-export tar.
 * Pure helpers: no network, no D1, no R2.
 */

export const WP_UPLOAD_RE =
  /(?:https?:)?\/\/(?:i[0-2]\.wp\.com\/)?(?:www\.)?(?:thefastestsectorcom\.wpcomstaging\.com|thefastestsector\.com)\/wp-content\/uploads\/[^\s"'<>)\\,?#&]+/gi

const HASH_PREFIX_RE = /^[0-9a-f]{5}-/i
const SIZE_SUFFIX_RE = /(?:-e\d{10,})?(?:-\d+x\d+(?:-\d+)?|-scaled(?:-\d+)?)(?=\.[^.]+$)/i
const REEXPORT_MONTH = '2026/12'
const REEXPORT_FROM = '2025/11'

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

export function indexTarFiles(files) {
  const byPath = new Map()
  const byHash = new Map()
  for (const file of files) {
    const path = String(file.path || '').replace(/^\.\//, '')
    const entry = { ...file, path }
    byPath.set(path.toLowerCase(), entry)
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
    throw new Error('Production queries must be a single SELECT')
  }
  return trimmed
}

export function assertStagingTarget(database, bucket) {
  if (database !== 'thefastestsector-staging' || bucket !== 'tfs-images-staging') {
    throw new Error('Restore writes are allowed only on staging D1 and staging R2')
  }
}
