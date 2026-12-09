import { describe, expect, it } from 'vitest'
import { wrapNewsletterHtml } from './newsletterHtml'

const VIEW_URL = 'https://thefastestsector.com/sector-sweep/issues/abc-123'

describe('wrapNewsletterHtml view in browser', () => {
  it('places the view-in-browser link above the banner', () => {
    const html = wrapNewsletterHtml('<p>Hello</p>', 'Preview line', { viewInBrowserUrl: VIEW_URL })
    expect(html).toContain(`href="${VIEW_URL}"`)
    expect(html).toContain('>View in browser</a>')
    expect(html).toContain('text-align:right')
    expect(html.indexOf('display:none')).toBeLessThan(html.indexOf('View in browser'))
    expect(html.indexOf('View in browser')).toBeLessThan(html.indexOf('<img'))
  })

  it('omits the link when no url is given', () => {
    const html = wrapNewsletterHtml('<p>Hello</p>', 'Preview')
    expect(html).not.toContain('View in browser')
  })

  it('shows a gray placeholder in the editor preview', () => {
    const html = wrapNewsletterHtml('<p>Hello</p>', '', { forPreview: true })
    expect(html).toContain('<span style="color:#aaaaaa">View in browser</span>')
    expect(html).not.toContain('>View in browser</a>')
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true)
  })

  it('renders a public web view without unsubscribe or the browser link', () => {
    const html = wrapNewsletterHtml(
      '<p>Hello</p><img src="/media/images/car.png" alt="Car" />',
      'Preview',
      {
        webView: true,
        title: 'Race week — Sector Sweep',
        viewInBrowserUrl: VIEW_URL,
        unsubscribeUrl: 'https://thefastestsector.com/unsubscribe?e=a@b.co&t=tok',
        assetOrigin: 'https://staging.thefastestsector.com',
      },
    )
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true)
    expect(html).toContain('<title>Race week — Sector Sweep</title>')
    expect(html).toContain('<meta name="robots" content="noindex" />')
    expect(html).not.toContain('View in browser')
    expect(html).not.toContain('unsubscribe?e=')
    expect(html).toContain('src="https://staging.thefastestsector.com/media/images/car.png"')
  })

  it('escapes the link, preview text, and title', () => {
    const html = wrapNewsletterHtml('<p>Hi</p>', 'A & B <script>', {
      viewInBrowserUrl: 'https://thefastestsector.com/sector-sweep/issues/a&b"<x>',
    })
    expect(html).toContain(
      'href="https://thefastestsector.com/sector-sweep/issues/a&amp;b&quot;&lt;x&gt;"',
    )
    expect(html).toContain('A &amp; B &lt;script&gt;')

    const web = wrapNewsletterHtml('<p>Hi</p>', '', {
      webView: true,
      title: '<script>alert(1)</script>',
    })
    expect(web).toContain('<title>&lt;script&gt;alert(1)&lt;/script&gt;</title>')
    expect(web).not.toContain('<title><script>')
  })
})
