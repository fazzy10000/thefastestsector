const BARE_DOMAIN_HREF =
  /href=(["'])(?![a-z][a-z0-9+.-]*:|[/#?.])((?:[a-z0-9-]+\.)+[a-z]{2,24}(?:[/?#][^"']*)?)\1/gi

const FILE_EXTENSION = /\.(?:jpe?g|png|gif|webp|svg|pdf|html?|php)(?:[?#]|$)/i

const INTERNAL_HOSTS = new Set([
  'thefastestsector.com',
  'www.thefastestsector.com',
  'thefastestsectorcom.wpcomstaging.com',
])

const NON_ARTICLE_SECTIONS = new Set([
  'category',
  'author',
  'team',
  'quiz',
  'games',
  'admin',
  'interactive',
  'api',
  'media',
])

/** href="twitter.com" is stored without a scheme, so the browser treats it as a path on this site. */
export function absolutizeBareLinks(html: string): string {
  return html.replace(BARE_DOMAIN_HREF, (match, quote: string, target: string) =>
    FILE_EXTENSION.test(target) ? match : `href=${quote}https://${target}${quote}`,
  )
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/**
 * Point same-site article links at the live path.
 * `lookup` receives a lowercased slug and returns /{category}/{slug}, or null.
 */
export function rewriteArticleLinks(html: string, lookup: (slug: string) => string | null): string {
  const absolutized = absolutizeBareLinks(html)
  return absolutized.replace(/href=(["'])([^"']*)\1/gi, (full, quote: string, target: string) => {
    const next = finalInternalPath(target, lookup)
    if (!next || next === target) return full
    return `href=${quote}${next}${quote}`
  })
}

function finalInternalPath(target: string, lookup: (slug: string) => string | null): string | null {
  const trimmed = target.trim()
  if (!trimmed || trimmed.startsWith('#') || /^(mailto:|tel:|javascript:)/i.test(trimmed)) return null

  let url: URL
  try {
    url = new URL(trimmed, 'https://thefastestsector.com')
  } catch {
    return null
  }

  if (!INTERNAL_HOSTS.has(url.hostname.toLowerCase())) return null

  const path = safeDecode(url.pathname).replace(/\/+$/, '') || '/'
  const dated = path.match(/^\/\d{4}\/\d{2}\/\d{2}\/([^/]+)$/)
  const legacyArticle = path.match(/^\/article\/([^/]+)$/i)
  const twoSegment = path.match(/^\/([^/]+)\/([^/]+)$/)
  if (!dated && !legacyArticle && twoSegment && NON_ARTICLE_SECTIONS.has(twoSegment[1].toLowerCase())) {
    return null
  }

  const slug = dated?.[1] ?? legacyArticle?.[1] ?? twoSegment?.[2]
  if (!slug) return null

  const suffix = `${url.search}${url.hash}`
  const dest = lookup(safeDecode(slug).toLowerCase())
  if (dest) return `${dest}${suffix}`

  if (twoSegment && !FILE_EXTENSION.test(slug) && /^(?:[a-z0-9-]+\.)+[a-z]{2,24}$/i.test(slug)) {
    return `https://${slug}${suffix}`
  }
  return null
}
