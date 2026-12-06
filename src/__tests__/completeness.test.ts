import { describe, expect, it } from 'vitest'
import appSource from '../App.tsx?raw'
import { ROUTE_MANIFEST, type RouteManifestEntry } from '../../e2e/route-manifest'

const TEST_FILES = import.meta.glob<string>(
  ['../**/*.test.{ts,tsx}', '../../worker/**/*.test.ts', '../../e2e/**/*.spec.ts'],
  { query: '?raw', import: 'default', eager: true },
)

/**
 * Strip JS/TS block and line comments while preserving newlines (so line numbers stay accurate)
 * and leaving string/template literals intact.
 */
function stripCommentsPreservingLines(source: string): string {
  let result = ''
  let i = 0
  const len = source.length

  while (i < len) {
    const ch = source[i]
    const next = source[i + 1]

    // Line comment
    if (ch === '/' && next === '/') {
      while (i < len && source[i] !== '\n') {
        i += 1
      }
      continue
    }

    // Block comment
    if (ch === '/' && next === '*') {
      i += 2
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') result += '\n'
        i += 1
      }
      i += 2
      continue
    }

    // String / template literal (skip comment-like sequences inside quotes)
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch
      result += ch
      i += 1
      while (i < len && source[i] !== quote) {
        if (source[i] === '\\' && i + 1 < len) {
          result += source[i] + source[i + 1]
          i += 2
          continue
        }
        result += source[i]
        i += 1
      }
      if (i < len) {
        result += source[i]
        i += 1
      }
      continue
    }

    result += ch
    i += 1
  }

  return result
}

/**
 * Extract every `<Route path="...">` pattern declared in `src/App.tsx`,
 * handling multiline JSX attributes and nested `{...}` expressions (e.g. `element={<ProtectedRoute>...}`).
 */
export function extractAppRoutePaths(tsxSource: string): string[] {
  const cleaned = stripCommentsPreservingLines(tsxSource)
  const paths: string[] = []
  const routeTagStart = /<Route(?=[\s/>])/g
  let match: RegExpExecArray | null

  while ((match = routeTagStart.exec(cleaned)) !== null) {
    let cursor = match.index + match[0].length
    let braceDepth = 0
    let quote: string | null = null

    while (cursor < cleaned.length) {
      const ch = cleaned[cursor]
      if (quote) {
        if (ch === '\\') {
          cursor += 2
          continue
        }
        if (ch === quote) quote = null
      } else if (ch === '"' || ch === "'" || ch === '`') {
        quote = ch
      } else if (ch === '{') {
        braceDepth += 1
      } else if (ch === '}') {
        braceDepth = Math.max(0, braceDepth - 1)
      } else if (ch === '>' && braceDepth === 0) {
        break
      }
      cursor += 1
    }

    const tagHeader = cleaned.slice(match.index, cursor + 1)
    const pathAttr = tagHeader.match(
      /\bpath\s*=\s*(?:"([^"]+)"|'([^']+)'|\{\s*["']([^"']+)["']\s*\})/,
    )
    const extracted = pathAttr?.[1] ?? pathAttr?.[2] ?? pathAttr?.[3]
    if (extracted) {
      paths.push(extracted)
    }
  }

  return paths
}

function sampleMatchesPattern(routePattern: string, samplePath: string): boolean {
  if (!samplePath.startsWith('/')) return false
  if (samplePath.includes(':') || samplePath.includes('*')) return false
  if (routePattern === '*') return samplePath.length > 1
  if (routePattern === '/') return samplePath === '/'

  const patternSegments = routePattern.split('/').filter(Boolean)
  const sampleSegments = samplePath.split('?')[0].split('/').filter(Boolean)
  if (patternSegments.length !== sampleSegments.length) return false

  return patternSegments.every((seg, idx) => {
    const sampleSeg = sampleSegments[idx]
    if (!sampleSeg) return false
    if (seg.startsWith(':')) return sampleSeg.length > 0
    return seg === sampleSeg
  })
}

const ONLY_CALL_PATTERN = new RegExp(
  '\\b(?:describe|it|test|suite)\\s*\\.\\s*' + 'only' + '\\s*\\(',
)
const SKIP_CALL_PATTERN = new RegExp(
  '\\b(?:describe|it|test|suite)(?:\\s*\\.\\s*describe)?\\s*\\.\\s*' + 'skip' + '\\s*\\(',
)
const APPROVED_SKIP_COMMENT = /(?:allow-skip|approved-skip)\s*:\s*\S+/i

export function scanTestSourceForForbiddenModifiers(
  filePath: string,
  rawSource: string,
): string[] {
  const violations: string[] = []
  const rawLines = rawSource.split(/\r?\n/)
  const strippedLines = stripCommentsPreservingLines(rawSource).split(/\r?\n/)

  for (let idx = 0; idx < strippedLines.length; idx += 1) {
    const codeLine = strippedLines[idx] ?? ''
    const lineNo = idx + 1

    if (ONLY_CALL_PATTERN.test(codeLine)) {
      violations.push(`${filePath}:${lineNo} contains forbidden focused test modifier`)
    }

    if (SKIP_CALL_PATTERN.test(codeLine)) {
      const currentRaw = rawLines[idx] ?? ''
      const prevRaw = idx > 0 ? (rawLines[idx - 1] ?? '') : ''
      const isApproved =
        APPROVED_SKIP_COMMENT.test(currentRaw) || APPROVED_SKIP_COMMENT.test(prevRaw)
      if (!isApproved) {
        violations.push(
          `${filePath}:${lineNo} contains unapproved skipped test (add "// allow-skip: <reason>" if intentional)`,
        )
      }
    }
  }

  return violations
}

describe('route manifest & anti-stubbing completeness gate', () => {
  const appRoutes = extractAppRoutePaths(appSource)

  it('extracts all routes from src/App.tsx and enforces 100% manifest parity', () => {
    expect(appRoutes.length).toBeGreaterThanOrEqual(60)

    const manifestPatterns = ROUTE_MANIFEST.map((entry) => entry.routePattern)
    const uniqueManifestPatterns = new Set(manifestPatterns)
    expect(uniqueManifestPatterns.size).toBe(manifestPatterns.length)

    const appRouteSet = new Set(appRoutes)
    const missingFromManifest = appRoutes.filter((route) => !uniqueManifestPatterns.has(route))
    const staleInManifest = manifestPatterns.filter((route) => !appRouteSet.has(route))

    expect(
      missingFromManifest,
      `Routes in src/App.tsx missing from e2e/route-manifest.ts: ${missingFromManifest.join(', ')}`,
    ).toEqual([])
    expect(
      staleInManifest,
      `Stale routes in e2e/route-manifest.ts missing from src/App.tsx: ${staleInManifest.join(', ')}`,
    ).toEqual([])
  })

  it('requires concrete sample paths, auth metadata, and heading hints on every manifest route', () => {
    const checkEntry = (entry: RouteManifestEntry) => {
      expect(
        sampleMatchesPattern(entry.routePattern, entry.samplePath),
        `Invalid samplePath "${entry.samplePath}" for routePattern "${entry.routePattern}"`,
      ).toBe(true)

      for (const variant of entry.samplePaths ?? []) {
        expect(
          sampleMatchesPattern(entry.routePattern, variant),
          `Invalid samplePaths variant "${variant}" for routePattern "${entry.routePattern}"`,
        ).toBe(true)
      }

      if (entry.category === 'admin-protected') {
        expect(entry.requiresAuth, `${entry.routePattern} must set requiresAuth: true`).toBe(true)
        expect(entry.requiredRole, `${entry.routePattern} must declare requiredRole`).toBeTruthy()
      } else {
        expect(entry.requiresAuth, `${entry.routePattern} must set requiresAuth: false`).toBe(false)
      }

      if (typeof entry.expectedHeading === 'string') {
        expect(entry.expectedHeading.trim().length).toBeGreaterThan(0)
      } else {
        expect(entry.expectedHeading.source.length).toBeGreaterThan(0)
      }

      expect(entry.tags.length, `${entry.routePattern} must have at least one tag`).toBeGreaterThan(
        0,
      )
    }

    for (const entry of ROUTE_MANIFEST) {
      checkEntry(entry)
    }
  })

  it('scans all unit, worker, and E2E test files for .only or unapproved .skip modifiers', () => {
    const entries = Object.entries(TEST_FILES)
    expect(entries.length).toBeGreaterThanOrEqual(24)

    const allViolations: string[] = []
    for (const [filePath, source] of entries) {
      allViolations.push(...scanTestSourceForForbiddenModifiers(filePath, source))
    }

    expect(allViolations, allViolations.join('\n')).toEqual([])
  })

  it('detects focused and unapproved skipped tests while permitting documented allow-skip comments', () => {
    const focused = ['it', 'only'].join('.') + '("focused", () => {})'
    const unapprovedSkip = ['test', 'skip'].join('.') + '("skipped", () => {})'
    const approvedSkip =
      '// allow-skip: requires LIVE_ADMIN_PASSWORD secret in live monitor\n' +
      ['test', 'skip'].join('.') +
      '(true, "missing secret")'

    expect(scanTestSourceForForbiddenModifiers('sample.test.ts', focused)).toHaveLength(1)
    expect(scanTestSourceForForbiddenModifiers('sample.spec.ts', unapprovedSkip)).toHaveLength(1)
    expect(scanTestSourceForForbiddenModifiers('sample.spec.ts', approvedSkip)).toEqual([])
  })
})
