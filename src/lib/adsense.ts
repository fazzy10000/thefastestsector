import {
  AD_PLACEMENTS,
  ADSENSE_PUBLISHER_ID_RE,
  ADSENSE_UNIT_ID_RE,
} from './contracts'
import type { AdPlacement, AdSlotConfig, AdsConfig } from './types'

const GOOGLE_ADS_TXT_TAG = 'f08c47fec0942fa0'

export function isValidPublisherId(value: string): boolean {
  return ADSENSE_PUBLISHER_ID_RE.test(value.trim())
}

export function isValidAdUnitId(value: string): boolean {
  return ADSENSE_UNIT_ID_RE.test(value.trim())
}

export function mergeAdsConfig(raw: unknown): AdsConfig {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const rawPublisher = typeof input.publisherId === 'string' ? input.publisherId.trim() : ''
  const publisherId = isValidPublisherId(rawPublisher) ? rawPublisher : ''
  const rawSlots =
    input.slots && typeof input.slots === 'object'
      ? (input.slots as Record<string, unknown>)
      : {}

  const slots = {} as Record<AdPlacement, AdSlotConfig>
  for (const placement of AD_PLACEMENTS) {
    const slot =
      rawSlots[placement] && typeof rawSlots[placement] === 'object'
        ? (rawSlots[placement] as Record<string, unknown>)
        : {}
    const mode = slot.mode === 'adsense' ? 'adsense' : 'custom'
    const rawUnit = typeof slot.adUnitId === 'string' ? slot.adUnitId.trim() : ''
    const adUnitId = isValidAdUnitId(rawUnit) ? rawUnit : ''
    slots[placement] = { mode, adUnitId }
  }

  return { publisherId, slots }
}

export function validateAdsConfigInput(
  raw: unknown,
): { ok: true; config: AdsConfig } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Invalid ads configuration payload' }
  }
  const input = raw as Record<string, unknown>
  const publisherId = typeof input.publisherId === 'string' ? input.publisherId.trim() : ''
  if (publisherId && !isValidPublisherId(publisherId)) {
    return { ok: false, error: 'Publisher ID must look like ca-pub-1234567890123456' }
  }

  const rawSlots =
    input.slots && typeof input.slots === 'object'
      ? (input.slots as Record<string, unknown>)
      : {}

  const slots = {} as Record<AdPlacement, AdSlotConfig>
  for (const placement of AD_PLACEMENTS) {
    const slot =
      rawSlots[placement] && typeof rawSlots[placement] === 'object'
        ? (rawSlots[placement] as Record<string, unknown>)
        : {}
    const mode = slot.mode === 'adsense' ? 'adsense' : 'custom'
    const adUnitId = typeof slot.adUnitId === 'string' ? slot.adUnitId.trim() : ''
    if (adUnitId && !isValidAdUnitId(adUnitId)) {
      return { ok: false, error: `Ad unit ID for ${placement} must be 6–20 digits` }
    }
    if (mode === 'adsense') {
      if (!publisherId) {
        return {
          ok: false,
          error: 'Enter your Google AdSense publisher ID before enabling an AdSense slot',
        }
      }
      if (!adUnitId) {
        return {
          ok: false,
          error: `Enter an AdSense ad unit ID for ${placement}`,
        }
      }
    }
    slots[placement] = { mode, adUnitId }
  }

  return { ok: true, config: { publisherId, slots } }
}

export function buildAdsTxt(publisherId: string): string | null {
  const trimmed = publisherId.trim()
  if (!isValidPublisherId(trimmed)) return null
  const pubId = trimmed.replace(/^ca-/, '')
  return `google.com, ${pubId}, DIRECT, ${GOOGLE_ADS_TXT_TAG}\n`
}

export function injectAdsenseHead(html: string, publisherId: string): string {
  const trimmed = publisherId.trim()
  if (!isValidPublisherId(trimmed)) return html
  if (
    html.includes('google-adsense-account') ||
    html.includes('pagead2.googlesyndication.com/pagead/js/adsbygoogle.js')
  ) {
    return html
  }
  const tags = [
    `<meta name="google-adsense-account" content="${trimmed}">`,
    `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${trimmed}" crossorigin="anonymous"></script>`,
  ].join('\n    ')
  return html.replace(/<\/head>/i, `    ${tags}\n  </head>`)
}
