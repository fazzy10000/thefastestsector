import { describe, expect, it } from 'vitest'
import {
  ActiveAdResponseSchema,
  AdsConfigSchema,
  DEFAULT_ADS_CONFIG,
} from '../../lib/contracts'
import {
  buildAdsTxt,
  injectAdsenseHead,
  isValidPublisherId,
  validateAdsConfigInput,
} from '../../lib/adsense'
import { shellDecision } from '../../../worker/routing'

describe('AdSense contracts and helpers', () => {
  it('validates default and populated AdsConfigSchema payloads', () => {
    expect(AdsConfigSchema.safeParse(DEFAULT_ADS_CONFIG).success).toBe(true)

    const valid = AdsConfigSchema.safeParse({
      publisherId: 'ca-pub-6387878551336875',
      slots: {
        'article-sidebar': { mode: 'adsense', adUnitId: '1234567890' },
        home: { mode: 'custom', adUnitId: '' },
        'in-article': { mode: 'custom', adUnitId: '' },
      },
    })
    expect(valid.success).toBe(true)

    const badPub = AdsConfigSchema.safeParse({
      ...DEFAULT_ADS_CONFIG,
      publisherId: 'pub-not-valid',
    })
    expect(badPub.success).toBe(false)

    const badUnit = AdsConfigSchema.safeParse({
      publisherId: 'ca-pub-6387878551336875',
      slots: {
        ...DEFAULT_ADS_CONFIG.slots,
        home: { mode: 'adsense', adUnitId: 'abc' },
      },
    })
    expect(badUnit.success).toBe(false)
  })

  it('validates ActiveAdResponseSchema for both custom and adsense modes', () => {
    expect(
      ActiveAdResponseSchema.safeParse({
        mode: 'custom',
        ad: null,
      }).success,
    ).toBe(true)

    expect(
      ActiveAdResponseSchema.safeParse({
        mode: 'adsense',
        publisherId: 'ca-pub-6387878551336875',
        adUnitId: '1234567890',
        ad: null,
      }).success,
    ).toBe(true)

    expect(
      ActiveAdResponseSchema.safeParse({
        mode: 'adsense',
        publisherId: '',
        adUnitId: '1234567890',
        ad: null,
      }).success,
    ).toBe(false)
  })

  it('validates server-side ads config rules', () => {
    expect(isValidPublisherId('ca-pub-6387878551336875')).toBe(true)
    expect(isValidPublisherId('pub-6387878551336875')).toBe(false)

    const missingPub = validateAdsConfigInput({
      publisherId: '',
      slots: {
        'article-sidebar': { mode: 'adsense', adUnitId: '1234567890' },
        home: { mode: 'custom', adUnitId: '' },
        'in-article': { mode: 'custom', adUnitId: '' },
      },
    })
    expect(missingPub.ok).toBe(false)

    const missingUnit = validateAdsConfigInput({
      publisherId: 'ca-pub-6387878551336875',
      slots: {
        'article-sidebar': { mode: 'adsense', adUnitId: '' },
        home: { mode: 'custom', adUnitId: '' },
        'in-article': { mode: 'custom', adUnitId: '' },
      },
    })
    expect(missingUnit.ok).toBe(false)

    const verificationOnly = validateAdsConfigInput({
      publisherId: 'ca-pub-6387878551336875',
      slots: DEFAULT_ADS_CONFIG.slots,
    })
    expect(verificationOnly.ok).toBe(true)
  })

  it('builds ads.txt and injects head verification tags once', () => {
    expect(buildAdsTxt('')).toBeNull()
    expect(buildAdsTxt('ca-pub-6387878551336875')).toBe(
      'google.com, pub-6387878551336875, DIRECT, f08c47fec0942fa0\n',
    )

    const baseHtml = '<!doctype html><html><head><title>TFS</title></head><body></body></html>'
    const injected = injectAdsenseHead(baseHtml, 'ca-pub-6387878551336875')
    expect(injected).toContain(
      '<meta name="google-adsense-account" content="ca-pub-6387878551336875">',
    )
    expect(injected).toContain(
      '<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-6387878551336875" crossorigin="anonymous"></script>',
    )

    // Idempotent if called again
    expect(injectAdsenseHead(injected, 'ca-pub-6387878551336875')).toBe(injected)
  })

  it('treats /ads.txt as a reserved non-article path', () => {
    expect(shellDecision('/ads.txt')).toEqual({ type: 'none' })
  })
})
