import { SELF, env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import {
  ActiveAdResponseSchema,
  AdsConfigResponseSchema,
  DEFAULT_ADS_CONFIG,
  parseContract,
} from '../../src/lib/contracts'
import { extractSessionCookie, seedAdminUser } from './setup'

async function loginAs(email: string, password: string): Promise<string> {
  const loginRes = await SELF.fetch('https://thefastestsector.com/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  expect(loginRes.status).toBe(200)
  return extractSessionCookie(loginRes.headers.get('Set-Cookie'))
}

describe('Worker + D1 integration: Google AdSense config, slots, ads.txt, and head tags', () => {
  it('returns 404 text/plain for /ads.txt and omits AdSense head tags when unconfigured', async () => {
    await env.DB.prepare('DELETE FROM settings WHERE id = ?').bind('ads').run()

    const adsTxtRes = await SELF.fetch('https://thefastestsector.com/ads.txt')
    expect(adsTxtRes.status).toBe(404)
    expect(adsTxtRes.headers.get('content-type')).toContain('text/plain')
    expect(await adsTxtRes.text()).not.toContain('<!doctype html')

    const homeRes = await SELF.fetch('https://thefastestsector.com/')
    expect(homeRes.status).toBe(200)
    const homeHtml = await homeRes.text()
    expect(homeHtml).not.toContain('google-adsense-account')
    expect(homeHtml).not.toContain('adsbygoogle.js')
  })

  it('validates config, serves ads.txt & head tags, and switches /api/ads/active between custom and adsense', async () => {
    const admin = await seedAdminUser({
      id: 'adsense-admin',
      email: 'adsense-admin@tfs.local',
    })
    const author = await seedAdminUser({
      id: 'adsense-author',
      email: 'adsense-author@tfs.local',
    })
    await env.DB.prepare('UPDATE users SET role = ? WHERE id = ?')
      .bind('author', author.id)
      .run()
    const adminCookie = await loginAs(admin.email, admin.password)
    const authorCookie = await loginAs(author.email, author.password)

    // Author lacks manage_ads permission
    const forbiddenRes = await SELF.fetch('https://thefastestsector.com/api/ads/config', {
      headers: { Cookie: authorCookie },
    })
    expect(forbiddenRes.status).toBe(403)

    // Invalid publisher ID rejected with 400
    const badPubRes = await SELF.fetch('https://thefastestsector.com/api/ads/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        ...DEFAULT_ADS_CONFIG,
        publisherId: 'not-a-pub-id',
      }),
    })
    expect(badPubRes.status).toBe(400)

    // AdSense slot without unit ID rejected with 400
    const missingUnitRes = await SELF.fetch('https://thefastestsector.com/api/ads/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        publisherId: 'ca-pub-6387878551956875',
        slots: {
          'article-sidebar': { mode: 'adsense', adUnitId: '' },
          home: { mode: 'custom', adUnitId: '' },
          'in-article': { mode: 'custom', adUnitId: '' },
        },
      }),
    })
    expect(missingUnitRes.status).toBe(400)

    // Seed an active custom ad in both article-sidebar and home
    const now = Date.now()
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO ads (id, name, placement, image_url, target_url, html, active, starts_at, ends_at, impressions, clicks, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, '', 1, NULL, NULL, 0, 0, ?, ?)`,
      ).bind(
        'custom-sidebar-ad',
        'Sidebar Sponsor',
        'article-sidebar',
        'https://thefastestsector.com/media/banner.png',
        'https://sponsor.example.com',
        now,
        now,
      ),
      env.DB.prepare(
        `INSERT INTO ads (id, name, placement, image_url, target_url, html, active, starts_at, ends_at, impressions, clicks, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, '', 1, NULL, NULL, 0, 0, ?, ?)`,
      ).bind(
        'custom-home-ad',
        'Home Sponsor',
        'home',
        'https://thefastestsector.com/media/home.png',
        'https://sponsor.example.com',
        now,
        now,
      ),
    ])

    // Save valid config: article-sidebar = adsense, home = custom
    const putRes = await SELF.fetch('https://thefastestsector.com/api/ads/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        publisherId: 'ca-pub-6387878551956875',
        slots: {
          'article-sidebar': { mode: 'adsense', adUnitId: '1234567890' },
          home: { mode: 'custom', adUnitId: '' },
          'in-article': { mode: 'custom', adUnitId: '' },
        },
      }),
    })
    expect(putRes.status).toBe(200)

    // Round-trip GET /api/ads/config
    const getConfigRes = await SELF.fetch('https://thefastestsector.com/api/ads/config', {
      headers: { Cookie: adminCookie },
    })
    expect(getConfigRes.status).toBe(200)
    const configBody = parseContract(
      AdsConfigResponseSchema,
      await getConfigRes.json(),
      'GET /api/ads/config',
    )
    expect(configBody.config.publisherId).toBe('ca-pub-6387878551956875')
    expect(configBody.config.slots['article-sidebar']).toEqual({
      mode: 'adsense',
      adUnitId: '1234567890',
    })

    // article-sidebar returns adsense mode and does NOT increment custom ad impressions
    const sidebarActiveRes = await SELF.fetch(
      'https://thefastestsector.com/api/ads/active?placement=article-sidebar',
    )
    expect(sidebarActiveRes.status).toBe(200)
    const sidebarActive = parseContract(
      ActiveAdResponseSchema,
      await sidebarActiveRes.json(),
      'GET /api/ads/active (adsense)',
    )
    expect(sidebarActive).toEqual({
      mode: 'adsense',
      publisherId: 'ca-pub-6387878551956875',
      adUnitId: '1234567890',
      ad: null,
    })

    const sidebarRow = await env.DB.prepare('SELECT impressions FROM ads WHERE id = ?')
      .bind('custom-sidebar-ad')
      .first<{ impressions: number }>()
    expect(sidebarRow?.impressions).toBe(0)

    // home returns custom mode and increments custom ad impressions
    const homeActiveRes = await SELF.fetch(
      'https://thefastestsector.com/api/ads/active?placement=home',
    )
    expect(homeActiveRes.status).toBe(200)
    const homeActive = parseContract(
      ActiveAdResponseSchema,
      await homeActiveRes.json(),
      'GET /api/ads/active (custom)',
    )
    expect(homeActive.mode).toBe('custom')
    expect(homeActive.ad?.id).toBe('custom-home-ad')

    const homeRow = await env.DB.prepare('SELECT impressions FROM ads WHERE id = ?')
      .bind('custom-home-ad')
      .first<{ impressions: number }>()
    expect(homeRow?.impressions).toBe(1)

    // /ads.txt returns 200 text/plain for GET and HEAD
    const adsTxtGet = await SELF.fetch('https://thefastestsector.com/ads.txt')
    expect(adsTxtGet.status).toBe(200)
    expect(adsTxtGet.headers.get('content-type')).toContain('text/plain')
    expect(await adsTxtGet.text()).toBe(
      'google.com, pub-6387878551956875, DIRECT, f08c47fec0942fa0\n',
    )

    const adsTxtHead = await SELF.fetch('https://thefastestsector.com/ads.txt', {
      method: 'HEAD',
    })
    expect(adsTxtHead.status).toBe(200)
    expect(adsTxtHead.headers.get('content-type')).toContain('text/plain')

    // Public HTML contains meta + script tags (use staff cookie to bypass edge cache in test)
    const homeHtmlRes = await SELF.fetch('https://thefastestsector.com/', {
      headers: { Cookie: adminCookie },
    })
    expect(homeHtmlRes.status).toBe(200)
    const homeHtml = await homeHtmlRes.text()
    expect(homeHtml).toContain(
      '<meta name="google-adsense-account" content="ca-pub-6387878551956875">',
    )
    expect(homeHtml).toContain(
      'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-6387878551956875',
    )

    // Admin HTML skips AdSense injection
    const adminHtmlRes = await SELF.fetch('https://thefastestsector.com/admin', {
      headers: { Cookie: adminCookie },
    })
    expect(adminHtmlRes.status).toBe(200)
    const adminHtml = await adminHtmlRes.text()
    expect(adminHtml).not.toContain('adsbygoogle.js')
    expect(adminHtml).not.toContain('google-adsense-account')

    // 404 HTML skips AdSense injection (AdSense policy: no ad scripts on error/empty pages)
    const notFoundHtmlRes = await SELF.fetch('https://thefastestsector.com/this-page-does-not-exist-404', {
      headers: { Cookie: adminCookie },
    })
    expect(notFoundHtmlRes.status).toBe(404)
    const notFoundHtml = await notFoundHtmlRes.text()
    expect(notFoundHtml).not.toContain('adsbygoogle.js')
    expect(notFoundHtml).not.toContain('google-adsense-account')

    // www /ads.txt redirects to canonical apex domain
    const wwwAdsTxtRes = await SELF.fetch('https://www.thefastestsector.com/ads.txt', {
      redirect: 'manual',
    })
    expect(wwwAdsTxtRes.status).toBe(301)
    expect(wwwAdsTxtRes.headers.get('location')).toBe('https://thefastestsector.com/ads.txt')
  })
})
