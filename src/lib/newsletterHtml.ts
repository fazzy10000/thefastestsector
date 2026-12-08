const BANNER = 'https://thefastestsector.com/sector-sweep-email-banner.png'
const SITE = 'https://thefastestsector.com'
const EMAIL_CONTENT_WIDTH = 544
const FONT_STACK =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"

const PREHEADER_PADDING = '&#847;&zwnj;&nbsp;'.repeat(50)

/** Gmail clips HTML emails larger than 102 KB (104,448 bytes). */
export const GMAIL_CLIP_LIMIT_BYTES = 102 * 1024

/** Count `<img>` tags using inline `data:image/...` base64 payloads (blocked & clipped by Gmail). */
export function countEmbeddedBase64Images(html: string): number {
  const matches = html.match(/<img\b[^>]*\bsrc=(["'])data:image\/[^"']+\1/gi)
  return matches ? matches.length : 0
}

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length
}

export type CompileNewsletterOptions = {
  subject?: string
  previewText?: string
  bannerUrl?: string
  unsubscribeUrl?: string
  forPreview?: boolean
  siteOrigin?: string
}

export type CompiledNewsletterEmail = {
  html: string
  text: string
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&rsquo;/gi, '’')
    .replace(/&lsquo;/gi, '‘')
    .replace(/&rdquo;/gi, '”')
    .replace(/&ldquo;/gi, '“')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&rarr;/gi, '→')
    .replace(/&#(\d+);/g, (_m, code: string) => {
      const n = Number.parseInt(code, 10)
      return Number.isFinite(n) ? String.fromCodePoint(n) : ''
    })
}

function isEmptyBody(html: string) {
  const stripped = html
    .replace(/<p>(\s|&nbsp;|<br\s*\/?>)*<\/p>/gi, '')
    .replace(/<br\s*\/?>/gi, '')
    .replace(/&nbsp;/gi, '')
    .trim()
  return !stripped
}

/** Make root-relative image and link paths absolute so email clients can load them. */
function absolutizeAssetUrls(html: string, origin: string) {
  const base = origin.replace(/\/$/, '')
  return html
    .replace(
      /(\bsrc=["'])(\/(?:newsletter|media|tfs-|sector-sweep)[^"']*)/gi,
      (_m, prefix: string, path: string) => `${prefix}${base}${path}`,
    )
    .replace(
      /(\bhref=["'])(\/[^/"'][^"']*)/gi,
      (_m, prefix: string, path: string) => `${prefix}${base}${path}`,
    )
}

/** Merge default inline CSS properties with any existing inline `style` attribute on an HTML tag. */
function mergeInlineStyle(attrs: string, defaultStyle: string, forceStyle = ''): string {
  const styleMatch = attrs.match(/\sstyle=(["'])([\s\S]*?)\1/i)
  const existing = styleMatch ? styleMatch[2].trim().replace(/;$/, '') : ''
  const parts = [defaultStyle.replace(/;$/, '')]
  if (existing) parts.push(existing)
  if (forceStyle) parts.push(forceStyle.replace(/;$/, ''))
  const merged = `${parts.filter(Boolean).join(';')};`

  if (styleMatch) {
    return attrs.replace(/\sstyle=(["'])([\s\S]*?)\1/i, ` style="${merged}"`)
  }
  return `${attrs} style="${merged}"`
}

function getAttr(attrs: string, name: string): string | null {
  const re = new RegExp(`\\b${name}=(["'])([\\s\\S]*?)\\1`, 'i')
  const m = attrs.match(re)
  return m ? m[2] : null
}

function renderCtaButtonTable(href: string, labelHtml: string): string {
  const safeHref = escapeHtml(decodeHtmlEntities(href.trim() || SITE))
  const label = labelHtml.replace(/<[^>]+>/g, '').trim() || 'Read more'
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0;border-collapse:separate;">
  <tr>
    <td align="center" bgcolor="#c8102e" style="border-radius:6px;background-color:#c8102e;">
      <a href="${safeHref}" target="_blank" style="display:inline-block;padding:12px 22px;font-family:${FONT_STACK};font-size:15px;font-weight:700;line-height:1.2;color:#ffffff;text-decoration:none;border-radius:6px;background-color:#c8102e;">${label}</a>
    </td>
  </tr>
</table>`
}

const TAG_STYLES: Record<string, string> = {
  p: `margin:0 0 16px;padding:0;color:#1f2937;font-family:${FONT_STACK};font-size:16px;line-height:1.65`,
  h1: `margin:0 0 14px;padding:0;color:#111827;font-family:${FONT_STACK};font-size:26px;line-height:1.25;font-weight:800`,
  h2: `margin:26px 0 10px;padding:0;color:#111827;font-family:${FONT_STACK};font-size:22px;line-height:1.3;font-weight:800`,
  h3: `margin:22px 0 8px;padding:0;color:#111827;font-family:${FONT_STACK};font-size:18px;line-height:1.35;font-weight:700`,
  h4: `margin:18px 0 6px;padding:0;color:#111827;font-family:${FONT_STACK};font-size:16px;line-height:1.4;font-weight:700`,
  ul: `margin:0 0 16px;padding:0 0 0 22px;color:#1f2937;font-family:${FONT_STACK};font-size:16px;line-height:1.65`,
  ol: `margin:0 0 16px;padding:0 0 0 22px;color:#1f2937;font-family:${FONT_STACK};font-size:16px;line-height:1.65`,
  li: `margin:0 0 8px;padding:0;color:#1f2937;font-family:${FONT_STACK};font-size:16px;line-height:1.65`,
  blockquote: `margin:20px 0;padding:12px 16px;border-left:4px solid #c8102e;background-color:#f9fafb;color:#374151;font-family:${FONT_STACK};font-size:16px;line-height:1.6;font-style:italic`,
  hr: 'border:0;border-top:1px solid #e5e7eb;margin:24px 0;height:1px',
  a: 'color:#c8102e;text-decoration:underline;font-weight:600',
  strong: 'font-weight:700;color:#111827',
  b: 'font-weight:700;color:#111827',
}

/**
 * Transform TipTap body HTML into email-client-safe HTML with inline styles on every element,
 * normalized 544px max-width images, and bulletproof CTA button tables.
 */
function inlineEmailBodyStyles(rawHtml: string): string {
  // 1. Expand CTA button paragraphs (`<p><a ... data-tfs-cta="true">Label</a></p>`)
  //    or standalone CTA links into bulletproof Outlook/Gmail button tables.
  const ctaPlaceholders: string[] = []
  let html = rawHtml.replace(
    /<p\b[^>]*>\s*<a\b([^>]*\bdata-tfs-cta=(["'])true\2[^>]*)>([\s\S]*?)<\/a>\s*<\/p>/gi,
    (_m, attrs: string, _q: string, inner: string) => {
      const href = getAttr(attrs, 'href') || SITE
      const idx = ctaPlaceholders.push(renderCtaButtonTable(href, inner)) - 1
      return `<!--TFS_CTA_${idx}-->`
    },
  )
  html = html.replace(
    /<a\b([^>]*\bdata-tfs-cta=(["'])true\2[^>]*)>([\s\S]*?)<\/a>/gi,
    (_m, attrs: string, _q: string, inner: string) => {
      const href = getAttr(attrs, 'href') || SITE
      const idx = ctaPlaceholders.push(renderCtaButtonTable(href, inner)) - 1
      return `<!--TFS_CTA_${idx}-->`
    },
  )

  // 2. Normalize all <img> tags so large uploads never blow out the 600px email table.
  html = html.replace(/<img\b([^>]*?)\s*\/?>/gi, (_m, rawAttrs: string) => {
    let attrs = rawAttrs
      // Remove fixed height attribute that can distort responsive scaling on mobile
      .replace(/\sheight=(["'])[^"']*\1/gi, '')

    const widthAttr = getAttr(attrs, 'width')
    const parsedWidth = widthAttr ? Number.parseInt(widthAttr, 10) : Number.NaN
    const targetWidth =
      Number.isFinite(parsedWidth) && parsedWidth > 0 && parsedWidth <= EMAIL_CONTENT_WIDTH
        ? parsedWidth
        : EMAIL_CONTENT_WIDTH

    if (/\swidth=(["'])[^"']*\1/i.test(attrs)) {
      attrs = attrs.replace(/\swidth=(["'])[^"']*\1/i, ` width="${targetWidth}"`)
    } else {
      attrs = `${attrs} width="${targetWidth}"`
    }

    attrs = mergeInlineStyle(
      attrs,
      `display:block;width:100%;max-width:${targetWidth}px;height:auto;border:0;outline:none;text-decoration:none;border-radius:6px;margin:16px 0`,
      `display:block;max-width:${targetWidth}px;height:auto;border:0`,
    )
    return `<img${attrs} />`
  })

  // 3. Inline styles on standard TipTap block and inline elements.
  for (const [tag, defaultStyle] of Object.entries(TAG_STYLES)) {
    const isVoid = tag === 'hr'
    const re = isVoid
      ? new RegExp(`<${tag}\\b([^>]*?)\\s*/?>`, 'gi')
      : new RegExp(`<${tag}\\b([^>]*)>`, 'gi')
    html = html.replace(re, (_m, rawAttrs: string) => {
      let attrs = mergeInlineStyle(rawAttrs, defaultStyle)
      if (tag === 'a' && !/\btarget=/i.test(attrs)) {
        attrs = `${attrs} target="_blank"`
      }
      return isVoid ? `<${tag}${attrs} />` : `<${tag}${attrs}>`
    })
  }

  // 4. Restore compiled CTA button tables untouched by generic <a> styling.
  html = html.replace(/<!--TFS_CTA_(\d+)-->/g, (_m, idxStr: string) => {
    const idx = Number.parseInt(idxStr, 10)
    return ctaPlaceholders[idx] ?? ''
  })

  return html
}

/** Generate a clean plain-text email version for deliverability and text-only clients. */
export function htmlToPlainText(
  html: string,
  opts?: { subject?: string; unsubscribeUrl?: string; siteOrigin?: string },
): string {
  const site = (opts?.siteOrigin || SITE).replace(/\/$/, '')
  let text = isEmptyBody(html) ? '' : absolutizeAssetUrls(html, site)

  text = text
    .replace(/<a\b[^>]*href=(["'])([\s\S]*?)\1[^>]*>([\s\S]*?)<\/a>/gi, (_m, _q, href: string, inner: string) => {
      const label = decodeHtmlEntities(inner.replace(/<[^>]+>/g, '').trim())
      const cleanHref = decodeHtmlEntities(href.trim())
      if (!label) return cleanHref
      if (label === cleanHref) return cleanHref
      return `${label} (${cleanHref})`
    })
    .replace(/<img\b[^>]*alt=(["'])([\s\S]*?)\1[^>]*>/gi, (_m, _q, alt: string) => {
      const cleanAlt = decodeHtmlEntities(alt.trim())
      return cleanAlt ? `\n[Image: ${cleanAlt}]\n` : '\n'
    })
    .replace(/<hr\b[^>]*>/gi, '\n---\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|h1|h2|h3|h4|blockquote|ul|ol|tr)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')

  text = decodeHtmlEntities(text)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  const header = opts?.subject?.trim() ? `${opts.subject.trim()}\n${'='.repeat(Math.min(60, opts.subject.trim().length))}\n\n` : ''
  const footerLines = [
    '---',
    `You're receiving this because you subscribed to Sector Sweep at ${site.replace(/^https?:\/\//, '')}.`,
    site,
  ]
  if (opts?.unsubscribeUrl) {
    footerLines.push(`Unsubscribe: ${opts.unsubscribeUrl}`)
  }

  return `${header}${text ? `${text}\n\n` : ''}${footerLines.join('\n')}`
}

/**
 * Compile a newsletter draft into a complete, email-client-safe HTML document and plain-text part.
 * Used identically for both admin preview and real Resend delivery so preview matches what arrives.
 */
export function compileNewsletterEmail(
  html: string,
  opts?: CompileNewsletterOptions,
): CompiledNewsletterEmail {
  const siteOrigin = (opts?.siteOrigin || SITE).replace(/\/$/, '')
  const banner = opts?.bannerUrl || BANNER
  const previewText = opts?.previewText?.trim() || ''
  const subject = opts?.subject?.trim() || 'Sector Sweep — The Fastest Sector'

  const preheader = previewText
    ? `<div style="display:none;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#f4f4f4;">${escapeHtml(previewText)} ${PREHEADER_PADDING}</div>`
    : ''

  const bodyHtml = isEmptyBody(html)
    ? `<p style="margin:0;padding:0;color:#9ca3af;font-style:italic;font-family:${FONT_STACK};font-size:15px;line-height:1.6;">Start writing in the editor — your newsletter content will appear here.</p>`
    : inlineEmailBodyStyles(opts?.forPreview ? html : absolutizeAssetUrls(html, siteOrigin))

  const unsub = opts?.unsubscribeUrl
    ? `<br /><a href="${escapeHtml(opts.unsubscribeUrl)}" target="_blank" style="color:#6b7280;text-decoration:underline;">Unsubscribe</a>`
    : opts?.forPreview
      ? `<br /><span style="color:#9ca3af;text-decoration:underline;">Unsubscribe</span>`
      : ''

  const doc = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="format-detection" content="telephone=no,address=no,email=no,date=no,url=no" />
  <meta name="color-scheme" content="light" />
  <meta name="supported-color-schemes" content="light" />
  <title>${escapeHtml(subject)}</title>${opts?.forPreview ? '\n  <base target="_blank" />' : ''}
  <!--[if mso]>
  <noscript>
    <xml>
      <o:OfficeDocumentSettings>
        <o:PixelsPerInch>96</o:PixelsPerInch>
      </o:OfficeDocumentSettings>
    </xml>
  </noscript>
  <![endif]-->
  <style>
    html, body { margin: 0 !important; padding: 0 !important; background-color: #f4f4f4 !important; width: 100% !important; height: 100% !important; }
    * { -ms-text-size-adjust: 100%; -webkit-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt !important; mso-table-rspace: 0pt !important; }
    img { -ms-interpolation-mode: bicubic; border: 0; height: auto; line-height: 100%; outline: none; text-decoration: none; }
    @media only screen and (max-width: 620px) {
      .tfs-outer { padding: 12px 8px !important; }
      .tfs-body { padding: 20px 18px 10px !important; }
      .tfs-footer { padding: 16px 18px 24px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f4;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;font-family:${FONT_STACK};">
  ${preheader}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f4f4f4" style="width:100%;background-color:#f4f4f4;margin:0;padding:0;border-collapse:collapse;">
    <tr>
      <td align="center" class="tfs-outer" style="padding:24px 12px;">
        <!--[if mso]>
        <table role="presentation" align="center" border="0" cellpadding="0" cellspacing="0" width="600" style="width:600px;">
        <tr><td style="line-height:0;font-size:0;mso-line-height-rule:exactly;">
        <![endif]-->
        <table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:600px;margin:0 auto;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;border-collapse:separate;">
          <tr>
            <td style="padding:0;line-height:0;font-size:0;background-color:#111111;">
              <a href="${siteOrigin}" target="_blank" style="display:block;text-decoration:none;">
                <img src="${banner}" alt="Sector Sweep Newsletter — The Fastest Sector" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;outline:none;text-decoration:none;" />
              </a>
            </td>
          </tr>
          <tr>
            <td class="tfs-body" style="padding:28px 28px 12px;color:#1f2937;font-family:${FONT_STACK};font-size:16px;line-height:1.65;word-break:break-word;overflow-wrap:break-word;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td class="tfs-footer" style="padding:18px 28px 28px;border-top:1px solid #eceef2;font-family:${FONT_STACK};font-size:12px;color:#6b7280;text-align:center;line-height:1.6;word-break:break-word;">
              You’re receiving this because you subscribed to Sector Sweep at
              <a href="${siteOrigin}" target="_blank" style="color:#c8102e;text-decoration:none;font-weight:600;">${siteOrigin.replace(/^https?:\/\//, '')}</a>.
              ${unsub}
            </td>
          </tr>
        </table>
        <!--[if mso]>
        </td></tr></table>
        <![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>`

  const text = htmlToPlainText(html, {
    subject: opts?.subject,
    unsubscribeUrl: opts?.unsubscribeUrl,
    siteOrigin,
  })

  return { html: doc, text }
}

export function wrapNewsletterHtml(
  html: string,
  previewText = '',
  opts?: { bannerUrl?: string; forPreview?: boolean; unsubscribeUrl?: string; subject?: string },
): string {
  return compileNewsletterEmail(html, {
    previewText,
    bannerUrl: opts?.bannerUrl,
    forPreview: opts?.forPreview,
    unsubscribeUrl: opts?.unsubscribeUrl,
    subject: opts?.subject,
  }).html
}

export type NewsletterTemplate = {
  id: string
  name: string
  description: string
  subject: string
  previewText: string
  html: string
  custom?: boolean
}

export const NEWSLETTER_TEMPLATES: NewsletterTemplate[] = [
  {
    id: 'blank',
    name: 'Blank',
    description: 'Sector Sweep banner header and footer only',
    subject: '',
    previewText: '',
    html: '<p></p>',
  },
  {
    id: 'monthly',
    name: 'Monthly Sector Sweep',
    description: 'Intro, top stories, and a closer',
    subject: 'Sector Sweep — Monthly edition',
    previewText: 'The month in motorsport, quick and quirky.',
    html: `<h2>Welcome to Sector Sweep</h2>
<img src="/newsletter/monthly.jpg" alt="Race cars on track" />
<p>The engines have barely cooled and already the paddock is talking. Here’s what mattered this month — and what to watch next.</p>
<h3>Top stories</h3>
<ul>
<li><strong>Story one</strong> — add your recap and a link.</li>
<li><strong>Story two</strong> — add your recap and a link.</li>
<li><strong>Story three</strong> — add your recap and a link.</li>
</ul>
<hr />
<h3>What we’re watching</h3>
<p>Preview the next race weekend, a driver to keep an eye on, or a question you want readers to argue about.</p>
<p><a href="https://thefastestsector.com" data-tfs-cta="true">Read the latest on TFS →</a></p>
<p>See you next month.<br/>— The Fastest Sector</p>`,
  },
  {
    id: 'recap',
    name: 'Race weekend recap',
    description: 'Qualifying, race, and talking point',
    subject: 'Race recap: [Grand Prix name]',
    previewText: 'Who won, who faded, and what it means.',
    html: `<h2>Race weekend recap</h2>
<p><strong>Event:</strong> [Grand Prix]<br/><strong>Winner:</strong> [Driver]<br/><strong>Team:</strong> [Team]</p>
<img src="/newsletter/recap.jpg" alt="Race weekend action — replace with your photo" />
<h3>How it unfolded</h3>
<p>Set the scene from qualifying through the flag. Keep it punchy — one or two paragraphs.</p>
<h3>The talking point</h3>
<blockquote>Strategy, a collision, a rookie moment — pick the one thing fans are still arguing about.</blockquote>
<h3>Championship picture</h3>
<p>Where the standings sit now, and who is under pressure heading to the next round.</p>
<p><a href="https://thefastestsector.com" data-tfs-cta="true">Read the full report on TFS →</a></p>`,
  },
  {
    id: 'breaking',
    name: 'Breaking news',
    description: 'Short alert with a headline and link',
    subject: 'Breaking: [headline]',
    previewText: 'Just in from the paddock.',
    html: `<h2>Breaking</h2>
<p><strong>[Headline goes here]</strong></p>
<img src="/newsletter/breaking.jpg" alt="Breaking story image — replace with your photo" />
<p>Two or three sentences on what happened, why it matters, and what comes next.</p>
<p><a href="https://thefastestsector.com" data-tfs-cta="true">Read the full story →</a></p>`,
  },
]
