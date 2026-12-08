import { compileNewsletterEmail, countEmbeddedBase64Images } from './newsletterHtml'
import {
  SITE_ORIGIN,
  buildUnsubscribeUrl,
  makeUnsubscribeToken,
} from './unsubscribeToken'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const BATCH_SIZE = 50
const MAX_RECIPIENTS = 2000

export function normalizeRecipientEmails(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return [...new Set(raw.map((e) => String(e).trim().toLowerCase()).filter((e) => EMAIL_RE.test(e)))]
}

/** `"Name" <user@domain>` or a bare address — avoids Resend mis-parsing unquoted display names. */
export function normalizeFromAddress(from: string): string {
  const trimmed = from.trim()
  const angled = trimmed.match(/^(.*?)<([^>]+)>\s*$/)
  if (!angled) return trimmed
  const email = angled[2].trim()
  const name = angled[1].trim().replace(/^["']|["']$/g, '')
  if (!name) return email
  return `"${name.replace(/"/g, '')}" <${email}>`
}

function explainResendError(status: number, message: string, from: string): string {
  const fromLower = from.toLowerCase()
  const usingTestSender = fromLower.includes('@resend.dev')
  const looksLikePlaceholder =
    /example\.com/i.test(message) ||
    /domain .* is not verified/i.test(message) ||
    /not verified/i.test(message) && /example\./i.test(fromLower)

  if (usingTestSender || looksLikePlaceholder) {
    return (
      'Resend could not send from the current From address. ' +
      'The test sender (onboarding@resend.dev) can only deliver to the email on your Resend account. ' +
      'For team resets to any inbox, verify thefastestsector.com at https://resend.com/domains and set NEWSLETTER_FROM to an address on that domain (e.g. noreply@thefastestsector.com), then redeploy.'
    )
  }

  return `Resend rejected the send (${status}): ${message}`
}

async function postResend(
  apiKey: string,
  path: string,
  body: unknown,
): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  const res = await fetch(`https://api.resend.com${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  if (res.ok) return { ok: true }
  const detail = await res.text()
  let message = detail.slice(0, 400)
  try {
    const parsed = JSON.parse(detail) as { message?: string }
    if (parsed.message) message = parsed.message
  } catch {
    // keep raw body
  }
  return { ok: false, status: res.status, message }
}

async function buildEmailPayload(input: {
  from: string
  to: string
  subject: string
  html: string
  previewText: string
  secret: string
  siteOrigin: string
}) {
  const token = await makeUnsubscribeToken(input.to, input.secret)
  const unsubscribeUrl = buildUnsubscribeUrl(input.siteOrigin, input.to, token)
  const compiled = compileNewsletterEmail(input.html, {
    subject: input.subject,
    previewText: input.previewText,
    unsubscribeUrl,
    siteOrigin: input.siteOrigin,
  })
  return {
    from: input.from,
    to: [input.to],
    subject: input.subject,
    html: compiled.html,
    text: compiled.text,
    headers: {
      'List-Unsubscribe': `<${unsubscribeUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  }
}

export async function sendViaResend(input: {
  apiKey: string
  from: string
  subject: string
  html: string
  previewText?: string
  emails: unknown
  /** HMAC secret for per-recipient unsubscribe tokens */
  secret: string
  siteOrigin?: string
}): Promise<{ sent: number } | { error: string; status: number }> {
  const subject = input.subject.trim()
  const html = input.html.trim()
  const emails = normalizeRecipientEmails(input.emails)
  const from = normalizeFromAddress(input.from)
  const previewText = input.previewText?.trim() ?? ''
  const siteOrigin = input.siteOrigin || SITE_ORIGIN

  if (!subject || !html) {
    return { error: 'Subject and body are required', status: 400 }
  }
  if (countEmbeddedBase64Images(html) > 0) {
    return {
      error:
        'This newsletter contains embedded base64 images that Gmail blocks and clips. Click “Upload to media library & fix” in the editor before sending.',
      status: 400,
    }
  }
  if (!input.secret) {
    return { error: 'SESSION_SECRET is required to generate unsubscribe links', status: 503 }
  }
  if (emails.length === 0) {
    return { error: 'No valid subscriber emails', status: 400 }
  }
  if (emails.length > MAX_RECIPIENTS) {
    return { error: `Too many recipients (max ${MAX_RECIPIENTS})`, status: 400 }
  }

  const fromLower = from.toLowerCase()
  if (/@gmail\.com\b/.test(fromLower) || /@googlemail\.com\b/.test(fromLower)) {
    return {
      error:
        'Resend cannot send from Gmail. Set NEWSLETTER_FROM to an address on a domain verified in Resend (for example hello@thefastestsector.com), then redeploy.',
      status: 400,
    }
  }

  if (emails.length === 1) {
    const payload = await buildEmailPayload({
      from,
      to: emails[0],
      subject,
      html,
      previewText,
      secret: input.secret,
      siteOrigin,
    })
    const result = await postResend(input.apiKey, '/emails', payload)
    if (!result.ok) {
      return { error: explainResendError(result.status, result.message, from), status: 502 }
    }
    return { sent: 1 }
  }

  let sent = 0
  for (let i = 0; i < emails.length; i += BATCH_SIZE) {
    const slice = emails.slice(i, i + BATCH_SIZE)
    const batch = await Promise.all(
      slice.map((to) =>
        buildEmailPayload({
          from,
          to,
          subject,
          html,
          previewText,
          secret: input.secret,
          siteOrigin,
        }),
      ),
    )
    const result = await postResend(input.apiKey, '/emails/batch', batch)
    if (!result.ok) {
      return { error: explainResendError(result.status, result.message, from), status: 502 }
    }
    sent += batch.length
  }

  return { sent }
}

/** One-off transactional email (no newsletter unsubscribe chrome). */
export async function sendTransactionalEmail(input: {
  apiKey: string
  from: string
  to: string
  subject: string
  html: string
}): Promise<{ ok: true } | { error: string; status: number }> {
  const to = String(input.to || '')
    .trim()
    .toLowerCase()
  const subject = input.subject.trim()
  const html = input.html.trim()
  const from = normalizeFromAddress(input.from)

  if (!EMAIL_RE.test(to)) {
    return { error: 'Invalid recipient email', status: 400 }
  }
  if (!subject || !html) {
    return { error: 'Subject and body are required', status: 400 }
  }

  const result = await postResend(input.apiKey, '/emails', {
    from,
    to: [to],
    subject,
    html,
  })
  if (!result.ok) {
    return { error: explainResendError(result.status, result.message, from), status: 502 }
  }
  return { ok: true }
}
