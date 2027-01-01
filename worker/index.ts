import { handleApi, publishDueScheduled } from './api'
import { announcePending } from './slackAnnounce'
import { announceDiscordPending } from './discordAnnounce'
import type { Env } from './env'
import { applyPrerender, buildDocument } from './prerender'
import { buildSitemap } from './sitemap'
import {
  articlePublicPath,
  canonicalSiteOrigin,
  decodePath,
  hasShareQuery,
  inboundScheme,
  isRetiredWordPress,
  isStaticAsset,
  legacyDecision,
  legacyLookupSlug,
  normalizePath,
  shellDecision,
} from './routing'
import { syncSchedule } from './schedule/sync'
import { STANDINGS_SERIES, getSeriesStandings } from './standings'
import { getF1Standings } from './standings/f1'
import { handleWordpressImage } from './wordpressImage'
import { ARTICLE_BY_SLUG, ARTICLE_REDIRECT_BY_SLUG } from './articleSql'
import { newsletterIssueId, renderNewsletterIssue } from './newsletterView'
import { purgePublicTags, readPublicCache, storePublicCache } from './publicCache'
import { buildAdsTxt, getAdsensePublisherId, injectAdsenseHead } from './adsense'

function redirect(to: string): Response {
  return new Response(null, {
    status: 301,
    headers: {
      Location: to,
      'Cache-Control': 'public, max-age=86400',
    },
  })
}

function absolute(origin: string, path: string, search: string): string {
  const safe = path.startsWith('/') && !path.startsWith('//') ? path : '/'
  return `${origin}${safe}${search}`
}

function gone(): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Gone</title></head><body><p>This page has been removed.</p></body></html>`
  return new Response(html, {
    status: 410,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'X-Robots-Tag': 'noindex',
      'Cache-Control': 'public, max-age=86400',
    },
  })
}

type ArticleRow = { category: string; slug: string; status: string }

async function findArticle(env: Env, slug: string): Promise<ArticleRow | null> {
  const key = slug.toLowerCase()
  const row = await env.DB.prepare(ARTICLE_BY_SLUG)
    .bind(key)
    .first<ArticleRow>()
  if (row?.slug) return row
  const redirected = await env.DB.prepare(ARTICLE_REDIRECT_BY_SLUG)
    .bind(key)
    .first<ArticleRow>()
  return redirected?.slug ? redirected : null
}

async function serveShell(
  request: Request,
  env: Env,
  status: number,
  robots?: string,
  ctx?: Pick<ExecutionContext, 'waitUntil'>,
): Promise<Response> {
  const url = new URL(request.url)
  const indexUrl = new URL('/index.html', url.origin)
  const indexResponse = await env.ASSETS.fetch(new Request(indexUrl.toString(), { method: 'GET' }))
  if (!indexResponse.ok) {
    return new Response('Not found', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex' },
    })
  }
  const headers = new Headers(indexResponse.headers)
  headers.set('Cache-Control', 'no-cache')
  headers.delete('content-length')
  headers.delete('content-encoding')
  const doc = await buildDocument(env, url, status, ctx)
  if (doc.httpStatus) status = doc.httpStatus
  if (status === 404) headers.set('X-Robots-Tag', 'noindex')
  if (robots || doc.robots) headers.set('X-Robots-Tag', robots || doc.robots || 'noindex')
  let rendered = applyPrerender(await indexResponse.text(), doc)
  const isAdminPath = url.pathname === '/admin' || url.pathname.startsWith('/admin/')
  if (status === 200 && !isAdminPath) {
    const publisherId = await getAdsensePublisherId(env).catch(() => '')
    if (publisherId) {
      rendered = injectAdsenseHead(rendered, publisherId)
    }
  }
  if (request.method === 'HEAD') {
    return new Response(null, { status, headers })
  }
  return storePublicCache(request, url, new Response(rendered, { status, headers }), env)
}

/** Race calendar and standings refresh. Article publish runs on every cron. */
const DAILY_SYNC_CRON = '0 6 * * *'

export default {
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const dailySync = controller.cron === DAILY_SYNC_CRON
    ctx.waitUntil(
      (async () => {
        const published = await publishDueScheduled(env).catch((err) => {
          console.error('scheduled publish failed', err)
          return null
        })
        if (published?.published) {
          await purgePublicTags(env, ['articles', 'sitemap']).catch((err) => {
            console.error('article cache purge failed', err)
          })
        }
        const freshIds = published?.ids ?? []
        await announcePending(env, freshIds.length ? freshIds : undefined).catch(() => {
          console.error('slack announce failed')
        })
        await announceDiscordPending(env, freshIds.length ? freshIds : undefined).catch(() => {
          console.error('discord announce failed')
        })
        if (!dailySync) return
        await syncSchedule(env.DB).catch((err) => {
          console.error('schedule sync failed', err)
        })
        await getF1Standings(env.DB).catch((err) => {
          console.error('f1 standings refresh failed', err)
        })
        for (const series of STANDINGS_SERIES) {
          await getSeriesStandings(env.DB, series).catch((err) => {
            console.error(`standings refresh failed for ${series}`, err)
          })
        }
        await purgePublicTags(env, ['schedule']).catch((err) => {
          console.error('schedule cache purge failed', err)
        })
      })(),
    )
  },

  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const forceNoIndex = env.APP_ENV === 'preview' || env.APP_ENV === 'staging'
    try {
      const response = await routeRequest(request, env, ctx)
      return forceNoIndex ? withPreviewRobots(response) : response
    } catch (err) {
      if (!isD1QuotaError(err)) throw err
      const url = new URL(request.url)
      if (url.pathname.startsWith('/api/')) {
        const res = new Response(JSON.stringify({ error: 'Busy, try again tomorrow' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
        })
        return forceNoIndex ? withPreviewRobots(res) : res
      }
      const shell = await servePlainShell(request, env)
      return forceNoIndex ? withPreviewRobots(shell) : shell
    }
  },
}

function withPreviewRobots(response: Response): Response {
  const headers = new Headers(response.headers)
  headers.set('X-Robots-Tag', 'noindex, nofollow')
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

function isD1QuotaError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err)
  return /exceeded D1|daily row read limit/i.test(message)
}

/** HTML shell with no prerender query, so a spent D1 cap does not become Error 1101. */
async function servePlainShell(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url)
  const index = await env.ASSETS.fetch(new Request(new URL('/index.html', url.origin).toString()))
  const headers = new Headers(index.headers)
  headers.set('Cache-Control', 'no-store')
  headers.set('Content-Type', 'text/html; charset=utf-8')
  if (request.method === 'HEAD') return new Response(null, { status: 503, headers })
  if (!index.ok) {
    return new Response('Busy, try again tomorrow', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }
  return new Response(index.body, { status: 503, headers })
}

/** Pages and article APIs publish due stories. The cron still publishes them if nobody visits. */
function requestPublishesDueArticles(url: URL, method: string): boolean {
  if (method !== 'GET' && method !== 'HEAD') return false
  const path = url.pathname
  if (path.startsWith('/media/') || path.startsWith('/assets/')) return false
  if (path.startsWith('/api/')) return path === '/api/articles' || path.startsWith('/api/articles/')
  if (path === '/sitemap.xml' || path === '/sitemap.xml/') return true
  if (/\.[a-zA-Z0-9]+$/.test(path)) return false
  return true
}

async function routeRequest(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url)
  const cached = await readPublicCache(request, url)
  if (cached) return cached

  if (requestPublishesDueArticles(url, request.method)) {
    const published = await publishDueScheduled(env).catch((err) => {
      console.error('scheduled publish failed', err)
      return null
    })
    if (published?.ids.length) {
      ctx.waitUntil(announcePending(env, published.ids))
      ctx.waitUntil(announceDiscordPending(env, published.ids))
    }
  }

    // Serve uploaded images from R2 (works locally and in production)
    if (
      (request.method === 'GET' || request.method === 'HEAD') &&
      url.pathname.startsWith('/media/')
    ) {
      const key = decodeURIComponent(url.pathname.slice('/media/'.length))
      if (!key || key.includes('..') || key.startsWith('/')) {
        return new Response('Not found', { status: 404 })
      }
      const object = await env.IMAGES.get(key)
      if (!object) return new Response('Not found', { status: 404 })
      const headers = new Headers()
      object.writeHttpMetadata(headers)
      headers.set('etag', object.httpEtag)
      headers.set('Cache-Control', 'public, max-age=31536000, immutable')
      headers.set('Access-Control-Allow-Origin', '*')
      if (request.method === 'HEAD') return new Response(null, { status: 200, headers })
      return new Response(object.body, { status: 200, headers })
    }

    if (request.method === 'GET' || request.method === 'HEAD') {
      const image = await handleWordpressImage(request, url, ctx)
      if (image) return image
    }

    const apiResponse = await handleApi(request, env, url, ctx)
    if (apiResponse) return storePublicCache(request, url, apiResponse, env)

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return env.ASSETS.fetch(request)
    }

    const scheme = inboundScheme(request, url)
    const canonicalOrigin = canonicalSiteOrigin(url, scheme, env.APP_ENV)
    const origin = canonicalOrigin ?? url.origin

    if (url.pathname === '/sitemap.xml' || url.pathname === '/sitemap.xml/') {
      if (canonicalOrigin) {
        return redirect(absolute(origin, '/sitemap.xml', ''))
      }
      const xml = await buildSitemap(env)
      const response = new Response(xml, {
        status: 200,
        headers: { 'Content-Type': 'application/xml; charset=utf-8' },
      })
      if (request.method === 'HEAD') return new Response(null, { status: 200, headers: response.headers })
      return storePublicCache(request, url, response, env)
    }

    if (url.pathname === '/ads.txt' || url.pathname === '/ads.txt/') {
      if (canonicalOrigin) {
        return redirect(absolute(origin, '/ads.txt', ''))
      }
      const publisherId = await getAdsensePublisherId(env)
      const body = buildAdsTxt(publisherId)
      if (!body) {
        const headers = {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-cache',
          'X-Robots-Tag': 'noindex',
        }
        return new Response(request.method === 'HEAD' ? null : 'Not found\n', {
          status: 404,
          headers,
        })
      }
      const headers = {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
      }
      return new Response(request.method === 'HEAD' ? null : body, {
        status: 200,
        headers,
      })
    }

    if (hasShareQuery(url) || isRetiredWordPress(url.pathname)) {
      return gone()
    }

    const decision = await legacyDecisionFor(url.pathname, env)
    if (decision.type === 'redirect') {
      return redirect(absolute(origin, decision.to, url.search))
    }
    if (decision.type === 'missing') {
      if (canonicalOrigin) {
        return redirect(absolute(origin, normalizePath(url.pathname), url.search))
      }
      return serveShell(request, env, 404, undefined, ctx)
    }

    if (isStaticAsset(url.pathname)) {
      const asset = await env.ASSETS.fetch(request)
      if (asset.ok || asset.status === 304) {
        if (canonicalOrigin) {
          await asset.body?.cancel()
          return redirect(absolute(origin, url.pathname, url.search))
        }
        return asset
      }
      await asset.body?.cancel()
    }

    const path = normalizePath(url.pathname)
    if (path !== url.pathname) {
      return redirect(absolute(origin, path, url.search))
    }

    const issueId = newsletterIssueId(path)
    if (issueId) {
      if (canonicalOrigin) return redirect(absolute(origin, path, url.search))
      return renderNewsletterIssue(env, issueId, request.method, origin, url.searchParams.get('from'))
    }

    const shell = shellDecision(path)
    if (shell.type === 'shell') {
      if (canonicalOrigin) return redirect(absolute(origin, path, url.search))
      const robots = path === '/admin' || path.startsWith('/admin/') ? 'noindex, nofollow' : undefined
      return serveShell(request, env, 200, robots, ctx)
    }

    if (shell.type === 'article') {
      const row = await findArticle(env, shell.slug)
      const preview = url.searchParams.get('preview') === 'true'
      if (row) {
        const folder = (row.category || 'other').trim() || 'other'
        const canonical = articlePublicPath(folder, row.slug)
        const same = decodePath(path) === `/${folder}/${row.slug}`
        if (row.status === 'published' && !same) {
          return redirect(absolute(origin, canonical, url.search))
        }
        if (same && (row.status === 'published' || preview)) {
          if (canonicalOrigin) return redirect(absolute(origin, path, url.search))
          return serveShell(request, env, 200, undefined, ctx)
        }
      }
    }

    if (canonicalOrigin) return redirect(absolute(origin, path, url.search))
    return serveShell(request, env, 404, undefined, ctx)
}

async function legacyDecisionFor(pathname: string, env: Env) {
  const slug = legacyLookupSlug(pathname)
  const row = slug ? await findArticle(env, slug) : null
  const dest = row?.status === 'published' ? articlePublicPath(row.category, row.slug) : null
  return legacyDecision(pathname, (candidate) => (candidate === slug ? dest : null))
}
