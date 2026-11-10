import { wordpressUploadPath } from '../src/lib/wordpressImage'

const ORIGIN = 'https://thefastestsectorcom.wpcomstaging.com'

/** Smaller copy of a WordPress upload, cached at the edge. Other hosts are refused. */
export async function handleWordpressImage(
  request: Request,
  url: URL,
  ctx?: Pick<ExecutionContext, 'waitUntil'>,
): Promise<Response | null> {
  if (url.pathname !== '/img') return null
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405 })
  }
  const path = wordpressUploadPath(url.searchParams.get('src') || '')
  if (!path) return new Response('Not found', { status: 404 })

  const cacheKey = new Request(new URL(`/img?src=${encodeURIComponent(path)}`, url.origin).toString(), {
    method: 'GET',
  })
  const cache = caches.default
  const hit = await cache.match(cacheKey)
  if (hit) {
    if (request.method === 'HEAD') return new Response(null, { status: hit.status, headers: hit.headers })
    return hit
  }

  const upstream = await fetch(`${ORIGIN}${path}?w=1280&quality=70`, {
    headers: { Accept: 'image/*' },
  })
  if (!upstream.ok) return new Response('Not found', { status: 404 })
  const type = upstream.headers.get('content-type') || ''
  if (!type.startsWith('image/')) {
    await upstream.body?.cancel()
    return new Response('Not found', { status: 404 })
  }
  const headers = new Headers()
  headers.set('Content-Type', type)
  headers.set('Cache-Control', 'public, max-age=31536000, immutable')
  headers.set('Access-Control-Allow-Origin', '*')
  const bytes = await upstream.arrayBuffer()
  const stored = new Response(bytes, { status: 200, headers })
  const put = cache.put(cacheKey, stored.clone()).catch((err) => {
    console.error('image cache', err)
  })
  if (ctx) ctx.waitUntil(put)
  if (request.method === 'HEAD') return new Response(null, { status: 200, headers })
  return stored
}
