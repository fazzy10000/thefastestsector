/**
 * Counting rules shared by the browser tracker and the Worker, modelled on Google Analytics:
 * known bots are excluded, sessions end after 30 minutes of inactivity, and a session's
 * traffic source comes from its first page view.
 */

export const SESSION_TIMEOUT_MS = 30 * 60_000

/** Reporting time zone, matching the GA4 property. */
export const ANALYTICS_TIME_ZONE = 'Europe/Dublin'

// CUBOT is a phone brand whose user agent would otherwise match "bot".
const KNOWN_BOT_UA =
  /bot\b|bot[/_-]|crawl|spider|slurp|headless|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|preview|facebookexternalhit|embedly|whatsapp|telegram|discord|skype|curl|wget|python|java\/|go-http|okhttp|axios|node-fetch|phantom|selenium|puppeteer|playwright|bytespider|perplexity|yandex|baidu/i

export function isKnownBotUserAgent(ua: string): boolean {
  if (!ua) return true
  return KNOWN_BOT_UA.test(ua.replace(/cubot/gi, ''))
}

/**
 * Cloud and hosting networks (ASNs) that real readers don't browse from, e.g. Google Cloud,
 * AWS, Azure, Alibaba, Tencent, DigitalOcean, OVH, Hetzner, Oracle, Linode, Vultr.
 * Privacy relays (Cloudflare, Akamai, Fastly) are deliberately not listed.
 */
export const DATA_CENTER_ASNS = new Set([
  15169, 396982, 19527, 16509, 14618, 8987, 8075, 45102, 37963, 132203, 45090, 14061, 16276,
  24940, 31898, 63949, 20473, 51167, 12876, 136907,
])

const SEARCH_ENGINES: [RegExp, string][] = [
  [/(^|\.)google\./, 'google'],
  [/(^|\.)bing\.com$/, 'bing'],
  [/(^|\.)duckduckgo\.com$/, 'duckduckgo'],
  [/(^|\.)yahoo\./, 'yahoo'],
  [/(^|\.)ecosia\.org$/, 'ecosia'],
]

/** Normalises a referrer host or utm_source to a GA-style session source. */
export function normalizeSource(raw: string): string {
  const value = raw.trim().toLowerCase().replace(/^www\./, '')
  if (!value) return '(direct)'
  for (const [pattern, name] of SEARCH_ENGINES) {
    if (pattern.test(value)) return name
  }
  return value
}
