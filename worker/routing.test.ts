import { describe, expect, it } from 'vitest'
import type { Env } from './env'
import worker from './index'
import { newsletterIssueId } from './newsletterView'
import {
  canonicalSiteOrigin,
  hasShareQuery,
  inboundScheme,
  isRetiredWordPress,
  isStaticAsset,
  legacyDecision,
  shellDecision,
} from './routing'

const live = (slug: string) => (slug === 'monaco-eprix' ? '/formula-e/monaco-eprix' : null)

describe('canonical host', () => {
  it('sends www and http to the https apex', () => {
    expect(canonicalSiteOrigin(new URL('https://www.thefastestsector.com/about'))).toBe(
      'https://thefastestsector.com',
    )
    expect(canonicalSiteOrigin(new URL('http://thefastestsector.com/about'))).toBe(
      'https://thefastestsector.com',
    )
    expect(canonicalSiteOrigin(new URL('http://www.thefastestsector.com/about/'))).toBe(
      'https://thefastestsector.com',
    )
  })

  it('sends a production workers.dev host to the apex', () => {
    expect(canonicalSiteOrigin(new URL('https://thefastestsector.example.workers.dev/about'))).toBe(
      'https://thefastestsector.com',
    )
    expect(
      canonicalSiteOrigin(
        new URL('https://thefastestsector.example.workers.dev/about'),
        'https',
        'production',
      ),
    ).toBe('https://thefastestsector.com')
  })

  it('keeps a preview workers.dev host on the preview origin', () => {
    expect(
      canonicalSiteOrigin(
        new URL('https://pr-42-thefastestsector.example.workers.dev/about'),
        'https',
        'preview',
      ),
    ).toBeNull()
  })

  it('keeps the staging host on staging', () => {
    expect(
      canonicalSiteOrigin(new URL('https://staging.thefastestsector.com/about'), 'https', 'staging'),
    ).toBeNull()
    expect(canonicalSiteOrigin(new URL('https://staging.thefastestsector.com/about'))).toBeNull()
  })

  it('serves 200 with X-Robots-Tag noindex, nofollow on preview workers.dev instead of 301 redirecting', async () => {
    const shellHtml =
      '<!doctype html><html><head><title>TFS</title></head><body><div id="root"></div></body></html>'
    const baseEnv: Env = {
      ASSETS: {
        fetch: async () =>
          new Response(shellHtml, {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          }),
      } as unknown as Fetcher,
      DB: {} as D1Database,
      IMAGES: {} as R2Bucket,
      R2_PUBLIC_URL: 'https://example.r2.dev',
      SESSION_SECRET: 'test-secret',
    }

    const ctx = {
      waitUntil: () => {},
      passThroughOnException: () => {},
    } as unknown as ExecutionContext

    const prodRes = await worker.fetch(
      new Request('https://thefastestsector.example.workers.dev/about'),
      baseEnv,
      ctx,
    )
    expect(prodRes.status).toBe(301)
    expect(prodRes.headers.get('Location')).toBe('https://thefastestsector.com/about')

    const previewRes = await worker.fetch(
      new Request('https://pr-42-thefastestsector.example.workers.dev/about'),
      { ...baseEnv, APP_ENV: 'preview' },
      ctx,
    )
    expect(previewRes.status).toBe(200)
    expect(previewRes.headers.get('Location')).toBeNull()
    expect(previewRes.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
  })

  it('leaves the apex and local dev alone', () => {
    expect(canonicalSiteOrigin(new URL('https://thefastestsector.com/about'))).toBeNull()
    expect(canonicalSiteOrigin(new URL('http://localhost:5173/about'))).toBeNull()
  })

  it('reads the visitor scheme when Cloudflare presents an https URL', () => {
    const url = new URL('https://thefastestsector.com/about')
    const request = new Request(url, { headers: { 'CF-Visitor': '{"scheme":"http"}' } })
    expect(inboundScheme(request, url)).toBe('http')
    expect(canonicalSiteOrigin(url, 'http')).toBe('https://thefastestsector.com')
  })
})

describe('static assets', () => {
  it('serves files and leaves the homepage to the prerender', () => {
    expect(isStaticAsset('/assets/index-abc.js')).toBe(true)
    expect(isStaticAsset('/tfs-logo.png')).toBe(true)
    expect(isStaticAsset('/robots.txt')).toBe(true)
    expect(isStaticAsset('/')).toBe(false)
    expect(isStaticAsset('/about')).toBe(false)
    expect(isStaticAsset('/formula-e/monaco-eprix')).toBe(false)
  })
})

describe('legacy redirects', () => {
  it('301s a dated permalink to the live article and 404s a miss', () => {
    expect(legacyDecision('/2026/05/19/monaco-eprix/', live)).toEqual({
      type: 'redirect',
      to: '/formula-e/monaco-eprix',
    })
    expect(legacyDecision('/2020/01/01/not-a-real-story', live)).toEqual({ type: 'missing' })
  })

  it('301s /article/slug and does not invent an /other/ URL', () => {
    expect(legacyDecision('/article/monaco-eprix', live)).toEqual({
      type: 'redirect',
      to: '/formula-e/monaco-eprix',
    })
    expect(legacyDecision('/article/missing-story/', live)).toEqual({ type: 'missing' })
  })

  it('301s the backlinked paths', () => {
    expect(legacyDecision('/about-us/', live)).toEqual({ type: 'redirect', to: '/about' })
    expect(legacyDecision('/tag/feeder-series/', live)).toEqual({
      type: 'redirect',
      to: '/category/feeder-series',
    })
  })

  it('keeps a series pillar on its own URL and still sends news hubs to the category page', () => {
    expect(legacyDecision('/formula-1', live)).toEqual({ type: 'passthrough' })
    expect(legacyDecision('/exclusive', live)).toEqual({ type: 'redirect', to: '/category/exclusive' })
    expect(legacyDecision('/about', live)).toEqual({ type: 'passthrough' })
    expect(legacyDecision('/not-a-page', live)).toEqual({ type: 'passthrough' })
  })
})

describe('retired wordpress', () => {
  it('marks feeds, tags, login, and page archives as gone', () => {
    expect(isRetiredWordPress('/feed/')).toBe(true)
    expect(isRetiredWordPress('/comments/feed')).toBe(true)
    expect(isRetiredWordPress('/wp-login.php')).toBe(true)
    expect(isRetiredWordPress('/wp-content/uploads/photo.jpg')).toBe(true)
    expect(isRetiredWordPress('/tag/formula-1/')).toBe(true)
    expect(isRetiredWordPress('/category/formula-1/page/2')).toBe(true)
    expect(isRetiredWordPress('/page/3')).toBe(true)
    expect(hasShareQuery(new URL('https://thefastestsector.com/about?share=facebook'))).toBe(true)
  })

  it('does not treat the feeder tag redirect or a live article as gone', () => {
    expect(isRetiredWordPress('/tag/feeder-series/')).toBe(false)
    expect(isRetiredWordPress('/formula-1/monaco-eprix')).toBe(false)
    expect(isRetiredWordPress('/about')).toBe(false)
  })
})

describe('app shell routes', () => {
  it('serves real pages and flags article URLs for a database check', () => {
    expect(shellDecision('/about')).toEqual({ type: 'shell' })
    expect(shellDecision('/category/formula-1/')).toEqual({ type: 'shell' })
    expect(shellDecision('/admin/login')).toEqual({ type: 'shell' })
    expect(shellDecision('/formula-1/facebook.com')).toEqual({
      type: 'article',
      category: 'formula-1',
      slug: 'facebook.com',
    })
  })

  it('rejects unknown sections', () => {
    expect(shellDecision('/category/not-a-series')).toEqual({ type: 'none' })
    expect(shellDecision('/this-page-does-not-exist')).toEqual({ type: 'none' })
    expect(shellDecision('/formula-1/a-story/extra')).toEqual({ type: 'none' })
    expect(shellDecision('/games/grid')).toEqual({ type: 'none' })
    expect(shellDecision('/interactive/nope')).toEqual({ type: 'none' })
    expect(shellDecision('/formula-1/results')).toEqual({ type: 'none' })
  })

  it('serves known games, interactive sections, and series pages', () => {
    expect(shellDecision('/games/lights-out')).toEqual({ type: 'shell' })
    expect(shellDecision('/interactive/polls')).toEqual({ type: 'shell' })
    expect(shellDecision('/interactive/polls/best-wheel-to-wheel')).toEqual({ type: 'shell' })
    expect(shellDecision('/interactive/predictions/monaco-winner')).toEqual({ type: 'shell' })
    expect(shellDecision('/interactive/polls/best-wheel-to-wheel/extra')).toEqual({ type: 'none' })
    expect(shellDecision('/interactive/games/lights-out')).toEqual({ type: 'none' })
    expect(shellDecision('/formula-1')).toEqual({ type: 'shell' })
    expect(shellDecision('/formula-1/drivers')).toEqual({ type: 'shell' })
    expect(shellDecision('/formula-1/drivers/max-verstappen')).toEqual({ type: 'shell' })
    expect(shellDecision('/circuits/monaco')).toEqual({ type: 'shell' })
  })

  it('leaves a Sector Sweep issue path to the newsletter page handler', () => {
    expect(newsletterIssueId('/sector-sweep/issues/e2e-newsletter-sent')).toBe('e2e-newsletter-sent')
    expect(newsletterIssueId('/sector-sweep/issues/id%20with%20space')).toBe('id with space')
    expect(newsletterIssueId('/sector-sweep/issues/a%2Fb')).toBeNull()
    expect(newsletterIssueId('/sector-sweep/issues/')).toBeNull()
    expect(newsletterIssueId('/sector-sweep')).toBeNull()
    expect(shellDecision('/sector-sweep/issues/x')).toEqual({ type: 'none' })
  })
})
