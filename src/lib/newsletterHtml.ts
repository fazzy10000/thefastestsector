const BANNER = 'https://thefastestsector.com/sector-sweep-email-banner.png'
const SITE = 'https://thefastestsector.com'
const BANNER_WIDTH = 600
const BANNER_HEIGHT = 200

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** Inbox preview text. The spacer stops the rest of the email leaking into the snippet. */
function hiddenPreview(previewText: string) {
  const pad = '&zwnj;&nbsp;'.repeat(48)
  return `<div style="display:none;font-size:1px;color:#f4f4f4;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(previewText)}${pad}</div>`
}

function isEmptyBody(html: string) {
  const stripped = html
    .replace(/<p>(\s|&nbsp;|<br\s*\/?>)*<\/p>/gi, '')
    .replace(/<br\s*\/?>/gi, '')
    .replace(/&nbsp;/gi, '')
    .trim()
  return !stripped
}

/** Make root-relative image paths absolute so email clients can load them. */
function absolutizeAssetUrls(html: string, origin: string) {
  const base = origin.replace(/\/$/, '')
  return html.replace(
    /(\bsrc=["'])(\/(?:newsletter|media|tfs-|sector-sweep)[^"']*)/gi,
    (_m, prefix: string, path: string) => `${prefix}${base}${path}`,
  )
}

export function wrapNewsletterHtml(
  html: string,
  previewText = '',
  opts?: {
    bannerUrl?: string
    forPreview?: boolean
    unsubscribeUrl?: string
    /** Absolute URL of the public browser copy. Omitted from the web view itself. */
    viewInBrowserUrl?: string
    /** Hosted browser copy: full document, no unsubscribe line, no view-in-browser row. */
    webView?: boolean
    title?: string
    /** Origin used to absolutize /media and /newsletter images. Defaults to the public site. */
    assetOrigin?: string
    /** Back navigation link shown at the top of the hosted web view only. */
    backLink?: { href: string; label: string }
  },
): string {
  const banner = opts?.bannerUrl || BANNER
  const preview = previewText ? hiddenPreview(previewText) : ''

  const webView = Boolean(opts?.webView)
  const assetOrigin = opts?.assetOrigin || SITE
  const body = isEmptyBody(html)
    ? `<p style="margin:0;color:#9ca3af;font-style:italic;font-size:15px">Start writing in the editor — your newsletter content will appear here.</p>`
    : webView || !opts?.forPreview
      ? absolutizeAssetUrls(html, assetOrigin)
      : html

  const unsub = webView
    ? ''
    : opts?.unsubscribeUrl
      ? `<br/><a href="${escapeHtml(opts.unsubscribeUrl)}" style="color:#888888;text-decoration:underline">Unsubscribe</a>`
      : opts?.forPreview
        ? `<br/><span style="color:#aaaaaa">Unsubscribe</span>`
        : ''

  const viewLink = webView
    ? ''
    : opts?.viewInBrowserUrl
      ? `<a href="${escapeHtml(opts.viewInBrowserUrl)}" style="color:#c8102e;text-decoration:underline">View in browser</a>`
      : opts?.forPreview
        ? `<span style="color:#aaaaaa">View in browser</span>`
        : ''

  // A blank first row sits ahead of the link. Gmail’s website hides the first
  // row that follows a display:none preview, and this row is the one it can take.
  const viewRow = viewLink
    ? `<tr>
          <td height="1" style="background:#ffffff;font-size:0;line-height:0;height:1px;">&nbsp;</td>
        </tr>
        <tr>
          <td align="right" style="background:#ffffff;padding:12px 16px 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:16px;color:#888888;text-align:right">
            ${viewLink}
          </td>
        </tr>`
    : ''

  const backRow =
    webView && opts?.backLink
      ? `<tr>
          <td align="left" style="background:#ffffff;padding:14px 20px;border-bottom:1px solid #ececec;font-family:Arial,Helvetica,sans-serif">
            <a href="${escapeHtml(opts.backLink.href)}" target="_self" class="tfs-back" style="display:inline-block;padding:7px 14px;border:1px solid #c8102e;border-radius:6px;font-size:13px;font-weight:700;line-height:1.2;color:#c8102e;text-decoration:none">&larr; ${escapeHtml(opts.backLink.label)}</a>
          </td>
        </tr>`
      : ''

  const table = `${preview}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f4f4;margin:0;font-family:Arial,Helvetica,sans-serif;border-collapse:collapse">
  <tr>
    <td align="center" style="padding:24px 12px">
      <!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
      <table class="tfs-container" role="presentation" width="${BANNER_WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:${BANNER_WIDTH}px;max-width:${BANNER_WIDTH}px;background:#ffffff;border-collapse:collapse">
        ${backRow || viewRow}
        <tr>
          <td style="padding:0;line-height:0;font-size:0" width="${BANNER_WIDTH}">
            <a href="${SITE}" style="display:block;text-decoration:none">
              <img class="tfs-banner" src="${banner}" alt="Sector Sweep Newsletter — The Fastest Sector" width="${BANNER_WIDTH}" height="${BANNER_HEIGHT}" border="0" style="display:block;width:${BANNER_WIDTH}px;max-width:100%;height:auto;border:0;outline:none;text-decoration:none" />
            </a>
          </td>
        </tr>
        <tr>
          <td class="tfs-body" style="padding:28px 28px 8px;color:#222222;line-height:1.65;font-size:16px;word-break:break-word">
            ${body}
          </td>
        </tr>
        <tr>
          <td style="padding:16px 28px 32px;font-size:12px;color:#888888;text-align:center;line-height:1.5;word-break:break-word">
            You’re receiving this because you subscribed to Sector Sweep at
            <a href="${SITE}" style="color:#c8102e;text-decoration:none">${SITE.replace('https://', '')}</a>.
            ${unsub}
          </td>
        </tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td>
  </tr>
</table>`

  const title = webView && opts?.title ? `<title>${escapeHtml(opts.title)}</title>\n  ` : ''
  const robots = webView ? `<meta name="robots" content="noindex" />\n  ` : ''

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  ${title}${robots}<base target="_blank" />
  <style>
    html, body { margin: 0; padding: 0; background: #f4f4f4; }
    .tfs-body img { max-width: 100% !important; height: auto !important; display: block; margin: 16px 0; }
    .tfs-body a { color: #c8102e; }
    .tfs-back:hover { background: #c8102e !important; color: #ffffff !important; }
    .tfs-body p { margin: 0 0 16px; }
    .tfs-body h2 { margin: 24px 0 8px; font-size: 22px; color: #111; }
    .tfs-body h3 { margin: 20px 0 8px; font-size: 18px; color: #111; }
    .tfs-body ul, .tfs-body ol { margin: 0 0 16px; padding-left: 22px; }
    @media only screen and (max-width: 620px) {
      .tfs-container { width: 100% !important; }
      .tfs-banner { width: 100% !important; height: auto !important; }
    }
  </style>
</head>
<body>${table}</body>
</html>`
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
<img src="/newsletter/monthly.jpg" alt="Race cars on track" width="544" style="width:100%;max-width:544px;height:auto;border:0;border-radius:4px" />
<p>The engines have barely cooled and already the paddock is talking. Here’s what mattered this month — and what to watch next.</p>
<h3>Top stories</h3>
<ul>
<li><strong>Story one</strong> — add your recap and a link.</li>
<li><strong>Story two</strong> — add your recap and a link.</li>
<li><strong>Story three</strong> — add your recap and a link.</li>
</ul>
<h3>What we’re watching</h3>
<p>Preview the next race weekend, a driver to keep an eye on, or a question you want readers to argue about.</p>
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
<img src="/newsletter/recap.jpg" alt="Race weekend action — replace with your photo" width="544" style="width:100%;max-width:544px;height:auto;border:0;border-radius:4px" />
<h3>How it unfolded</h3>
<p>Set the scene from qualifying through the flag. Keep it punchy — one or two paragraphs.</p>
<h3>The talking point</h3>
<p>Strategy, a collision, a rookie moment — pick the one thing fans are still arguing about.</p>
<h3>Championship picture</h3>
<p>Where the standings sit now, and who is under pressure heading to the next round.</p>
<p><a href="https://thefastestsector.com">Read the full report on TFS →</a></p>`,
  },
  {
    id: 'breaking',
    name: 'Breaking news',
    description: 'Short alert with a headline and link',
    subject: 'Breaking: [headline]',
    previewText: 'Just in from the paddock.',
    html: `<h2>Breaking</h2>
<p><strong>[Headline goes here]</strong></p>
<img src="/newsletter/breaking.jpg" alt="Breaking story image — replace with your photo" width="544" style="width:100%;max-width:544px;height:auto;border:0;border-radius:4px" />
<p>Two or three sentences on what happened, why it matters, and what comes next.</p>
<p><a href="https://thefastestsector.com">Read the full story →</a></p>`,
  },
]
