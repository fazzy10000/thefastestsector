import { useEffect, useLayoutEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { SESSION_TIMEOUT_MS, isKnownBotUserAgent, normalizeSource } from './analyticsRules'
import { getVisitorId } from './visitorId'

const SESSION_KEY = 'tfs_session'

type Session = { id: string; source: string; lastActivity: number }

let lastTrackedPath = ''
let gatedPath = ''

function sessionSource(): string {
  const utm = new URLSearchParams(window.location.search).get('utm_source')
  if (utm) return normalizeSource(utm)
  try {
    const ref = document.referrer ? new URL(document.referrer) : null
    if (ref && ref.hostname !== window.location.hostname) return normalizeSource(ref.hostname)
  } catch {
    // ignore invalid referrer
  }
  return '(direct)'
}

/** GA-style session: a new one starts after 30 minutes without a page view. */
function touchSession(): Session {
  const now = Date.now()
  let session: Session | null = null
  try {
    session = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null') as Session | null
  } catch {
    session = null
  }
  if (!session || now - session.lastActivity > SESSION_TIMEOUT_MS) {
    session = { id: crypto.randomUUID(), source: sessionSource(), lastActivity: now }
  }
  session.lastActivity = now
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  } catch {
    // storage unavailable: the session lasts for this page only
  }
  return session
}

export function trackPageview(path: string) {
  if (path.startsWith('/admin')) return
  if (path === lastTrackedPath) return
  if (navigator.webdriver || isKnownBotUserAgent(navigator.userAgent)) return
  lastTrackedPath = path
  const session = touchSession()
  try {
    fetch('/api/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        path,
        visitorId: getVisitorId(),
        sessionId: session.id,
        source: session.source,
      }),
      keepalive: true,
    }).catch(() => {})
  } catch {
    // tracking must never break the page
  }
}

/** Tracks the current route unless the rendered page registered a gate via usePageviewGate. */
export function usePageview() {
  const { pathname } = useLocation()
  useEffect(() => {
    if (gatedPath === pathname) return
    trackPageview(pathname)
  }, [pathname])
}

export type PageviewStatus = 'loading' | 'found' | 'missing'

/**
 * For pages whose content may not exist (articles, authors, 404s): the view only counts once
 * status is 'found'. Layout effects run before the parent's usePageview effect, so the gate is
 * always registered in time.
 */
export function usePageviewGate(status: PageviewStatus) {
  const { pathname } = useLocation()
  useLayoutEffect(() => {
    gatedPath = pathname
  }, [pathname])
  useEffect(() => {
    if (status === 'found') trackPageview(pathname)
  }, [status, pathname])
}
