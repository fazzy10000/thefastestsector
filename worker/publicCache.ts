import type { Env } from './env'
import { COOKIE_NAME } from './env'

export type PublicTag = 'articles' | 'schedule' | 'sitemap'

const TRACKING = new Set(['fbclid', 'gclid', 'mc_cid', 'mc_eid'])

/** 5 minutes until a live purge has been proven. Then 4 hours, or 6 for the sitemap. */
export function edgeTtl(env: Env, tag: PublicTag): number {
  if (env.CACHE_PURGE_PROVEN !== '1') return 300
  return tag === 'sitemap' ? 21_600 : 14_400
}

export function publicCacheTag(url: URL): PublicTag | null {
  const path = url.pathname.length > 1 && url.pathname.endsWith('/') ? url.pathname.slice(0, -1) : url.pathname
  if (path === '/sitemap.xml') return 'sitemap'
  if (path === '/api/schedule' || path === '/api/standings') return 'schedule'
  if (
    path === '/api/articles' ||
    path === '/api/settings' ||
    path === '/api/authors' ||
    path === '/api/quizzes' ||
    path === '/api/pillar'
  ) {
    return 'articles'
  }
  if (
    path.startsWith('/api/') ||
    path.startsWith('/admin') ||
    path.startsWith('/media/') ||
    path.startsWith('/assets/')
  ) {
    return null
  }
  if (/\.[a-zA-Z0-9]+$/.test(path)) return null
  return 'articles'
}

function hasStaffCookie(request: Request): boolean {
  const cookie = request.headers.get('Cookie') || ''
  return cookie.split(';').some((part) => {
    const trimmed = part.trim()
    return trimmed.startsWith(`${COOKIE_NAME}=`) && trimmed.length > COOKIE_NAME.length + 1
  })
}

export function publicCacheKey(url: URL): Request {
  const clean = new URL(url.href)
  for (const key of [...clean.searchParams.keys()]) {
    if (TRACKING.has(key) || key.startsWith('utm_')) clean.searchParams.delete(key)
  }
  clean.searchParams.sort()
  return new Request(clean.toString(), { method: 'GET' })
}

function mayUseCache(request: Request, url: URL): boolean {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false
  if (url.searchParams.get('preview') === 'true') return false
  if (hasStaffCookie(request)) return false
  return publicCacheTag(url) !== null
}

function edgeCache(): Cache | null {
  return (globalThis as { caches?: { default?: Cache } }).caches?.default ?? null
}

export async function readPublicCache(request: Request, url: URL): Promise<Response | null> {
  const cache = edgeCache()
  if (!cache || !mayUseCache(request, url)) return null
  const hit = await cache.match(publicCacheKey(url))
  if (!hit) return null
  if (request.method === 'HEAD') {
    return new Response(null, { status: hit.status, headers: hit.headers })
  }
  return hit
}

export async function storePublicCache(
  request: Request,
  url: URL,
  response: Response,
  env: Env,
): Promise<Response> {
  const tag = publicCacheTag(url)
  const cache = edgeCache()
  if (!cache || !tag || request.method !== 'GET' || response.status !== 200 || response.headers.has('Set-Cookie')) {
    return response
  }
  if (url.searchParams.get('preview') === 'true' || hasStaffCookie(request)) return response
  const headers = new Headers(response.headers)
  const ttl = edgeTtl(env, tag)
  headers.set('Cache-Control', `public, max-age=60, s-maxage=${ttl}`)
  headers.set('Cache-Tag', tag)
  const body = await response.arrayBuffer()
  const stored = new Response(body, { status: 200, headers })
  await cache.put(publicCacheKey(url), stored.clone())
  return stored
}

export async function purgePublicTags(env: Env, tags: PublicTag[]): Promise<void> {
  const token = env.CACHE_PURGE_TOKEN
  const zone = env.CACHE_ZONE_ID
  if (!token || !zone) {
    console.error('cache purge skipped: missing token or zone')
    return
  }
  const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${zone}/purge_cache`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ tags }),
  })
  if (!res.ok) console.error('cache purge failed', res.status)
}
