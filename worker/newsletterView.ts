import { wrapNewsletterHtml } from '../src/lib/newsletterHtml'
import type { Env } from './env'

const ISSUE_PATH = /^\/sector-sweep\/issues\/([^/]+)$/

/** Issue id from `/sector-sweep/issues/:id`, or null when the path is something else. */
export function newsletterIssueId(pathname: string): string | null {
  const match = pathname.match(ISSUE_PATH)
  if (!match) return null
  try {
    const id = decodeURIComponent(match[1])
    if (!id || id.includes('/') || id.includes('\\') || id.includes('..')) return null
    return id
  } catch {
    return null
  }
}

export function newsletterIssueUrl(origin: string, id: string): string {
  const base = origin.replace(/\/$/, '')
  return `${base}/sector-sweep/issues/${encodeURIComponent(id)}`
}

function plain(status: number, method: string, body: string): Response {
  const headers = {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex',
  }
  if (method === 'HEAD') return new Response(null, { status, headers })
  return new Response(body, { status, headers })
}

export function resolveNewsletterBackLink(
  from: string | null | undefined,
  id: string,
): { href: string; label: string } {
  switch (from) {
    case 'sector-sweep':
      return { href: '/sector-sweep', label: 'Back to The Fastest Sector' }
    case 'admin-list':
      return { href: '/admin/newsletter', label: 'Back to Newsletters' }
    case 'admin-edit':
      return {
        href: `/admin/newsletter/edit/${encodeURIComponent(id)}`,
        label: 'Back to Newsletter Editor',
      }
    default:
      return { href: '/', label: 'Back to The Fastest Sector' }
  }
}

/** Public HTML copy of one sent Sector Sweep issue. Drafts and unknown ids are 404. */
export async function renderNewsletterIssue(
  env: Env,
  id: string,
  method: string,
  origin: string,
  from?: string | null,
): Promise<Response> {
  const row = await env.DB.prepare(
    `SELECT subject, preview_text, content FROM newsletters WHERE id = ? AND status = 'sent'`,
  )
    .bind(id)
    .first<{ subject: string; preview_text: string; content: string }>()

  if (!row) return plain(404, method, 'Not found')

  const html = wrapNewsletterHtml(row.content || '', row.preview_text || '', {
    webView: true,
    title: `${row.subject} — Sector Sweep`,
    assetOrigin: origin,
    backLink: resolveNewsletterBackLink(from, id),
  })
  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex',
  }
  if (method === 'HEAD') return new Response(null, { status: 200, headers })
  return new Response(html, { status: 200, headers })
}
