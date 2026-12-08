import { useEffect, useRef, useState } from 'react'
import { ActiveAdResponseSchema } from '../lib/contracts'
import { normalizeExternalUrl } from '../lib/normalizeExternalUrl'
import type { ActiveAdResponse, AdPlacement } from '../lib/types'

export type { AdPlacement }

declare global {
  interface Window {
    adsbygoogle?: unknown[]
  }
}

let adsenseScriptPromise: Promise<void> | null = null

function ensureAdsenseScript(publisherId: string): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve()
  const existing = document.querySelector<HTMLScriptElement>(
    'script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]',
  )
  if (existing) return Promise.resolve()
  if (adsenseScriptPromise) return adsenseScriptPromise

  adsenseScriptPromise = new Promise<void>((resolve) => {
    const script = document.createElement('script')
    script.async = true
    script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(publisherId)}`
    script.crossOrigin = 'anonymous'
    script.dataset.adsenseInjected = 'true'
    script.onload = () => resolve()
    script.onerror = () => resolve()
    document.head.appendChild(script)
  })
  return adsenseScriptPromise
}

function AdsenseUnit({
  publisherId,
  adUnitId,
  className = '',
}: {
  publisherId: string
  adUnitId: string
  className?: string
}) {
  const insRef = useRef<HTMLModElement | null>(null)
  const pushedRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    void ensureAdsenseScript(publisherId).then(() => {
      if (cancelled || pushedRef.current) return
      const el = insRef.current
      if (!el || el.getAttribute('data-adsbygoogle-status')) return
      pushedRef.current = true
      try {
        window.adsbygoogle = window.adsbygoogle || []
        window.adsbygoogle.push({})
      } catch {
        // Ignore AdSense push errors when ad blockers or hidden containers prevent fill.
      }
    })
    return () => {
      cancelled = true
    }
  }, [publisherId, adUnitId])

  return (
    <div className={`overflow-hidden ${className}`}>
      <p className="text-[10px] uppercase tracking-widest text-gray-400 dark:text-white/40 mb-1.5 text-center">
        Advertisement
      </p>
      <div className="rounded-lg overflow-hidden min-h-[90px]">
        <ins
          ref={insRef}
          className="adsbygoogle block w-full min-h-[90px]"
          style={{ display: 'block' }}
          data-ad-client={publisherId}
          data-ad-slot={adUnitId}
          data-ad-format="auto"
          data-full-width-responsive="true"
        />
      </div>
    </div>
  )
}

export default function AdSlot({
  placement,
  className = '',
}: {
  placement: AdPlacement
  className?: string
}) {
  const [slot, setSlot] = useState<ActiveAdResponse | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch(`/api/ads/active?placement=${encodeURIComponent(placement)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: unknown) => {
        if (cancelled || !data) return
        const parsed = ActiveAdResponseSchema.safeParse(data)
        if (parsed.success) {
          setSlot(parsed.data)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [placement])

  if (!slot) return null

  if (slot.mode === 'adsense') {
    return (
      <AdsenseUnit
        key={`${placement}-${slot.publisherId}-${slot.adUnitId}`}
        publisherId={slot.publisherId}
        adUnitId={slot.adUnitId}
        className={className}
      />
    )
  }

  const ad = slot.ad
  if (!ad) return null
  if (!ad.imageUrl && !ad.html) return null

  const href = normalizeExternalUrl(ad.targetUrl) || '#'

  const recordClick = () => {
    try {
      fetch(`/api/ads/${ad.id}/click`, { method: 'POST', keepalive: true }).catch(() => {})
    } catch {
      // ignore
    }
  }

  return (
    <div className={`overflow-hidden ${className}`}>
      <p className="text-[10px] uppercase tracking-widest text-gray-400 dark:text-white/40 mb-1.5 text-center">
        Advertisement
      </p>
      {ad.html ? (
        <div
          onClick={recordClick}
          className="rounded-lg overflow-hidden"
          dangerouslySetInnerHTML={{ __html: ad.html }}
        />
      ) : (
        <a
          href={href}
          target="_blank"
          rel="noopener sponsored"
          onClick={recordClick}
          className="block rounded-lg overflow-hidden border border-gray-100 dark:border-white/10"
        >
          <img
            src={ad.imageUrl}
            alt="Advertisement"
            width={728}
            height={90}
            decoding="async"
            loading="lazy"
            className="w-full h-auto max-h-32 object-contain"
          />
        </a>
      )}
    </div>
  )
}
