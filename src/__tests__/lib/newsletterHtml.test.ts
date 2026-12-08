import { describe, expect, it } from 'vitest'
import {
  GMAIL_CLIP_LIMIT_BYTES,
  compileNewsletterEmail,
  countEmbeddedBase64Images,
  htmlToPlainText,
  utf8ByteLength,
  wrapNewsletterHtml,
} from '../../lib/newsletterHtml'
import { sendViaResend } from '../../lib/resendSend'

describe('compileNewsletterEmail', () => {
  it('emits a full email HTML document with viewport meta and Outlook MSO wrapper for real sends', () => {
    const { html } = compileNewsletterEmail('<p>Hello paddock</p>', {
      subject: 'August Sector Sweep',
      previewText: 'Top stories from the weekend',
      unsubscribeUrl: 'https://thefastestsector.com/unsubscribe?token=abc',
    })

    expect(html.startsWith('<!DOCTYPE html>')).toBe(true)
    expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1.0" />')
    expect(html).toContain('<!--[if mso]>')
    expect(html).toContain('width="600"')
    expect(html).toContain('<title>August Sector Sweep</title>')
    expect(html).toContain('https://thefastestsector.com/unsubscribe?token=abc')

    // Never place <style> inside <body> where Gmail/Outlook strip it
    const bodyStart = html.indexOf('<body')
    expect(bodyStart).toBeGreaterThan(0)
    expect(html.slice(bodyStart)).not.toContain('<style')
  })

  it('inlines styles onto all TipTap body elements so Gmail and Outlook render consistently', () => {
    const draft = [
      '<h2>Main Story</h2>',
      '<h3>Subhead</h3>',
      '<p>Paragraph with <strong>bold</strong> and <a href="https://example.com">a link</a>.</p>',
      '<ul><li>Bullet one</li></ul>',
      '<blockquote>A paddock quote</blockquote>',
      '<hr />',
    ].join('')

    const { html } = compileNewsletterEmail(draft)

    expect(html).toMatch(/<h2[^>]*style="[^"]*font-size:22px[^"]*"/)
    expect(html).toMatch(/<h3[^>]*style="[^"]*font-size:18px[^"]*"/)
    expect(html).toMatch(/<p[^>]*style="[^"]*font-size:16px[^"]*line-height:1\.65[^"]*"/)
    expect(html).toMatch(/<strong[^>]*style="[^"]*font-weight:700[^"]*"/)
    expect(html).toMatch(/<a[^>]*href="https:\/\/example\.com"[^>]*style="[^"]*color:#c8102e[^"]*"/)
    expect(html).toMatch(/<ul[^>]*style="[^"]*padding:0 0 0 22px[^"]*"/)
    expect(html).toMatch(/<li[^>]*style="[^"]*margin:0 0 8px[^"]*"/)
    expect(html).toMatch(/<blockquote[^>]*style="[^"]*border-left:4px solid #c8102e[^"]*"/)
    expect(html).toMatch(/<hr[^>]*style="[^"]*border-top:1px solid #e5e7eb[^"]*"/)
  })

  it('normalizes TipTap images to max 544px width and absolutizes relative URLs on send', () => {
    const { html } = compileNewsletterEmail(
      '<p><img src="/media/race-photo.jpg" alt="Start of the race" height="1600"></p>',
    )

    expect(html).toContain('src="https://thefastestsector.com/media/race-photo.jpg"')
    expect(html).toContain('width="544"')
    expect(html).not.toContain('height="1600"')
    expect(html).toMatch(/<img[^>]*style="[^"]*max-width:544px[^"]*height:auto[^"]*"/)
  })

  it('compiles CTA links into bulletproof email button tables', () => {
    const { html } = compileNewsletterEmail(
      '<p><a href="https://thefastestsector.com/f1/monaco" data-tfs-cta="true">Read the report →</a></p>',
    )

    expect(html).toContain('bgcolor="#c8102e"')
    expect(html).toContain('href="https://thefastestsector.com/f1/monaco"')
    expect(html).toContain('color:#ffffff;text-decoration:none')
    expect(html).toContain('Read the report →')
  })

  it('pads hidden preheader text so inbox snippets do not pull banner or footer copy', () => {
    const { html } = compileNewsletterEmail('<p>Body</p>', {
      previewText: 'Short inbox teaser',
    })

    expect(html).toContain('Short inbox teaser')
    expect(html).toContain('&#847;&zwnj;&nbsp;')
    expect(html).toContain('mso-hide:all')
  })

  it('generates a clean plain-text fallback with links and unsubscribe URL', () => {
    const text = htmlToPlainText(
      '<h2>Race Wrap</h2><p>Check out <a href="https://thefastestsector.com/f1/test">our report</a>.</p><ul><li>Point A</li></ul>',
      {
        subject: 'Sector Sweep #12',
        unsubscribeUrl: 'https://thefastestsector.com/unsubscribe?token=xyz',
      },
    )

    expect(text).toContain('Sector Sweep #12')
    expect(text).toContain('Race Wrap')
    expect(text).toContain('our report (https://thefastestsector.com/f1/test)')
    expect(text).toContain('- Point A')
    expect(text).toContain('Unsubscribe: https://thefastestsector.com/unsubscribe?token=xyz')
    expect(text).not.toContain('<p>')
  })

  it('uses the same compiled document for preview and send (differing only in preview helpers)', () => {
    const draft = '<h2>Preview check</h2><p>Exact match.</p>'
    const preview = wrapNewsletterHtml(draft, 'Teaser', { forPreview: true })
    const sent = wrapNewsletterHtml(draft, 'Teaser', {
      unsubscribeUrl: 'https://thefastestsector.com/unsubscribe?token=1',
    })

    expect(preview.startsWith('<!DOCTYPE html>')).toBe(true)
    expect(sent.startsWith('<!DOCTYPE html>')).toBe(true)
    expect(preview).toContain('<base target="_blank" />')
    expect(sent).not.toContain('<base target="_blank" />')
    expect(preview).toMatch(/<h2[^>]*style="[^"]*font-size:22px[^"]*"/)
    expect(sent).toMatch(/<h2[^>]*style="[^"]*font-size:22px[^"]*"/)
  })

  it('renders a placeholder message when the draft body is empty', () => {
    const { html } = compileNewsletterEmail('<p></p>')
    expect(html).toContain('Start writing in the editor')
  })

  it('detects embedded base64 images and keeps normal newsletters well under Gmail 102 KB clip limit', () => {
    const normal = compileNewsletterEmail('<h2>Issue 01</h2><p>Quick update from the paddock.</p>')
    expect(countEmbeddedBase64Images(normal.html)).toBe(0)
    expect(utf8ByteLength(normal.html)).toBeLessThan(GMAIL_CLIP_LIMIT_BYTES)

    const withBase64 = '<p>Hi</p><img src="data:image/png;base64,iVBORw0KGgo=" alt="pasted" />'
    expect(countEmbeddedBase64Images(withBase64)).toBe(1)
  })

  it('blocks sending via Resend when embedded base64 images are present', async () => {
    const result = await sendViaResend({
      apiKey: 're_test_123',
      from: 'noreply@thefastestsector.com',
      subject: 'Issue 01',
      html: '<p>Test</p><img src="data:image/png;base64,iVBORw0KGgo=" />',
      emails: ['reader@example.com'],
      secret: 'test-secret',
    })

    expect('error' in result).toBe(true)
    if ('error' in result) {
      expect(result.status).toBe(400)
      expect(result.error).toContain('base64')
    }
  })
})
