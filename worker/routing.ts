import { GAMES } from '../src/data/gameContent'
import { interactiveSection } from '../src/lib/interactiveSections'
import { isPillarPath, isSeriesPillar, RESERVED_ARTICLE_SLUGS } from '../src/lib/pillars'

/** Public site origin. www and http both 301 here. */
export const CANONICAL_ORIGIN = 'https://thefastestsector.com'
export const CANONICAL_HOST = 'thefastestsector.com'

const RESERVED_SLUGS = new Set([
  'article',
  'category',
  'search',
  'standings',
  'quizzes',
  'quiz',
  'schedule',
  'about',
  'contact',
  'join',
  'privacy',
  'policies',
  'editorial-policy',
  'corrections-policy',
  'terms',
  'unsubscribe',
  'sector-sweep',
  'interactive',
  'games',
  'author',
  'team',
  'admin',
  'api',
  'media',
  'assets',
  'favicon.svg',
  'icons.svg',
  'robots.txt',
  'sitemap.xml',
  'ads.txt',
])

/** Category folder used in article URLs: /{category}/{slug}. `news` is a hub, not an article folder. */
export const ARTICLE_CATEGORIES = new Set([
  'formula-1',
  'feeder-series',
  'formula-e',
  'indycar',
  'exclusive',
  'f1-academy',
  'other',
])

const CATEGORY_PAGES = new Set([...ARTICLE_CATEGORIES, 'news'])

const STATIC_REDIRECTS: Record<string, string> = {
  '/about-us': '/about',
  '/join-the-fastest-sector-team-today': '/join',
  '/join-us': '/join',
  '/privacy-policy': '/privacy',
  '/terms-of-service': '/terms',
  '/terms-and-conditions': '/terms',
  '/tag/feeder-series': '/category/feeder-series',
}

const EXACT_PAGES = new Set([
  '/',
  '/search',
  '/standings',
  '/quizzes',
  '/schedule',
  '/about',
  '/contact',
  '/join',
  '/privacy',
  '/policies',
  '/editorial-policy',
  '/corrections-policy',
  '/terms',
  '/unsubscribe',
  '/sector-sweep',
  '/interactive',
  '/games',
])

export type LegacyDecision =
  | { type: 'redirect'; to: string }
  | { type: 'missing' }
  | { type: 'passthrough' }

export type ShellDecision =
  | { type: 'shell' }
  | { type: 'article'; category: string; slug: string }
  | { type: 'none' }

/** Scheme the visitor used. Cloudflare often calls the Worker with an https URL even for an http client. */
export function inboundScheme(request: Request, url: URL): 'http' | 'https' {
  const visitor = request.headers.get('CF-Visitor')
  if (visitor) {
    try {
      const parsed = JSON.parse(visitor) as { scheme?: string }
      if (parsed.scheme === 'http' || parsed.scheme === 'https') return parsed.scheme
    } catch {
      // Ignore a malformed header and fall through.
    }
  }
  const forwarded = request.headers.get('X-Forwarded-Proto')
  if (forwarded === 'http' || forwarded === 'https') return forwarded
  return url.protocol === 'http:' ? 'http' : 'https'
}

/** https://thefastestsector.com when the request used http or www. Null on the apex, localhost, staging, and preview workers.dev. */
export function canonicalSiteOrigin(
  url: URL,
  scheme?: 'http' | 'https',
  appEnv?: string,
): string | null {
  const host = url.hostname.toLowerCase()
  if (appEnv === 'staging' || host === `staging.${CANONICAL_HOST}`) return null
  if (host.endsWith('.workers.dev')) {
    return appEnv === 'preview' ? null : CANONICAL_ORIGIN
  }
  if (host !== CANONICAL_HOST && host !== `www.${CANONICAL_HOST}`) return null
  const used = scheme ?? (url.protocol === 'http:' ? 'http' : 'https')
  if (used === 'https' && host === CANONICAL_HOST) return null
  return CANONICAL_ORIGIN
}

/** Real files (JS, CSS, images). `/` is the homepage, not index.html. */
export function isStaticAsset(pathname: string): boolean {
  if (pathname === '/' || pathname === '/index.html') return false
  return /\/[^/]+\.[a-z0-9]{1,8}$/i.test(pathname)
}

export function normalizePath(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith('/')) return pathname.slice(0, -1)
  return pathname
}

export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** Retired WordPress URLs. /tag/feeder-series is a redirect, handled separately. */
export function isRetiredWordPress(pathname: string): boolean {
  const path = normalizePath(pathname).toLowerCase()
  if (path === '/tag/feeder-series') return false
  if (path === '/wp-login.php' || path === '/xmlrpc.php') return true
  if (path === '/feed' || path.endsWith('/feed')) return true
  if (path === '/wp-admin' || path.startsWith('/wp-admin/')) return true
  if (path === '/wp-content' || path.startsWith('/wp-content/')) return true
  if (path === '/wp-includes' || path.startsWith('/wp-includes/')) return true
  if (path === '/wp-json' || path.startsWith('/wp-json/')) return true
  if (path.startsWith('/wp-')) return true
  if (path.startsWith('/tag/')) return true
  if (/^\/page\/\d+$/.test(path) || /\/page\/\d+$/.test(path)) return true
  if (/^\/\d{4}$/.test(path)) return true
  if (/^\/\d{4}\/\d{2}$/.test(path)) return true
  if (/^\/\d{4}\/\d{2}\/\d{2}$/.test(path)) return true
  return false
}

export function hasShareQuery(url: URL): boolean {
  return url.searchParams.has('share')
}

/** Slug that legacyDecision will look up, if this path needs an article match. */
export function legacyLookupSlug(pathname: string): string | null {
  const path = normalizePath(pathname)
  if (STATIC_REDIRECTS[path.toLowerCase()] || STATIC_REDIRECTS[path]) return null
  const oldArticle = path.match(/^\/article\/([^/]+)$/i)
  if (oldArticle) return safeDecode(oldArticle[1])
  const dated = path.match(/^\/\d{4}\/\d{2}\/\d{2}\/([^/]+)$/)
  if (dated) return safeDecode(dated[1])
  const bare = path.match(/^\/([^/]+)$/)
  if (!bare) return null
  const raw = safeDecode(bare[1])
  const key = raw.toLowerCase()
  if (RESERVED_SLUGS.has(key) || CATEGORY_PAGES.has(key)) return null
  return raw
}

/**
 * Old permalinks and the one-segment shortcuts.
 * `lookup` returns the live /{category}/{slug} for a published article, or null.
 * Dated and /article/ misses are real 404s. An unknown one-segment path is left for later.
 */
export function legacyDecision(
  pathname: string,
  lookup: (slug: string) => string | null,
): LegacyDecision {
  const path = normalizePath(pathname)
  const staticTarget = STATIC_REDIRECTS[path.toLowerCase()] ?? STATIC_REDIRECTS[path]
  if (staticTarget) return { type: 'redirect', to: staticTarget }

  const oldArticle = path.match(/^\/article\/([^/]+)$/i)
  if (oldArticle) {
    const dest = lookup(safeDecode(oldArticle[1]))
    return dest ? { type: 'redirect', to: dest } : { type: 'missing' }
  }

  const dated = path.match(/^\/\d{4}\/\d{2}\/\d{2}\/([^/]+)$/)
  if (dated) {
    const dest = lookup(safeDecode(dated[1]))
    return dest ? { type: 'redirect', to: dest } : { type: 'missing' }
  }

  const bare = path.match(/^\/([^/]+)$/)
  if (bare) {
    const raw = safeDecode(bare[1])
    const key = raw.toLowerCase()
    if (RESERVED_SLUGS.has(key)) return { type: 'passthrough' }
    if (isSeriesPillar(key)) return { type: 'passthrough' }
    if (CATEGORY_PAGES.has(key)) return { type: 'redirect', to: `/category/${key}` }
    const dest = lookup(raw)
    if (dest) return { type: 'redirect', to: dest }
  }

  return { type: 'passthrough' }
}

/** Known app routes. Article URLs are checked against D1 by the caller. */
export function shellDecision(pathname: string): ShellDecision {
  const path = normalizePath(pathname)
  if (EXACT_PAGES.has(path)) return { type: 'shell' }
  if (path === '/admin' || path.startsWith('/admin/')) return { type: 'shell' }
  if (/^\/author\/[^/]+$/.test(path)) return { type: 'shell' }
  if (/^\/team\/[^/]+$/.test(path)) return { type: 'shell' }
  if (/^\/quiz\/[^/]+$/.test(path)) return { type: 'shell' }
  if (/^\/circuits\/[^/]+$/.test(path)) return { type: 'shell' }

  const game = path.match(/^\/games\/([^/]+)$/)
  if (game) return GAMES.some((item) => item.id === game[1]) ? { type: 'shell' } : { type: 'none' }

  if (/^\/interactive\/(?:polls|predictions)\/[^/]+$/.test(path)) return { type: 'shell' }

  const section = path.match(/^\/interactive\/([^/]+)$/)
  if (section) return interactiveSection(section[1]) ? { type: 'shell' } : { type: 'none' }

  if (isPillarPath(path)) return { type: 'shell' }

  const categoryPage = path.match(/^\/category\/([^/]+)$/)
  if (categoryPage) {
    const key = safeDecode(categoryPage[1]).toLowerCase()
    return CATEGORY_PAGES.has(key) ? { type: 'shell' } : { type: 'none' }
  }

  const article = path.match(/^\/([^/]+)\/([^/]+)$/)
  if (article) {
    const category = safeDecode(article[1]).toLowerCase()
    if (ARTICLE_CATEGORIES.has(category)) {
      const slug = safeDecode(article[2])
      if (RESERVED_ARTICLE_SLUGS.has(slug.toLowerCase())) return { type: 'none' }
      return { type: 'article', category, slug }
    }
  }

  return { type: 'none' }
}

export function decodePath(pathname: string): string {
  return pathname
    .split('/')
    .map((part) => safeDecode(part))
    .join('/')
}

export function articlePublicPath(category: string, slug: string): string {
  const folder = (category || 'other').trim() || 'other'
  return `/${encodeURIComponent(folder)}/${encodeURIComponent(slug)}`
}
