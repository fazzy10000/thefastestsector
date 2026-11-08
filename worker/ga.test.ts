import { describe, it, expect, vi, afterEach } from 'vitest'
import { GaNotConfiguredError, gaDateToIso, lastDays, runGaReports } from './ga'
import type { Env } from './env'

async function serviceAccountJson(): Promise<string> {
  const { privateKey } = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair
  const der = new Uint8Array((await crypto.subtle.exportKey('pkcs8', privateKey)) as ArrayBuffer)
  const b64 = btoa(String.fromCharCode(...der)).replace(/(.{64})/g, '$1\n')
  return JSON.stringify({
    type: 'service_account',
    client_email: 'stats@example.iam.gserviceaccount.com',
    private_key: `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----\n`,
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('runGaReports', () => {
  it('requires the property ID and service account secret', async () => {
    const env = { GA_PROPERTY_ID: '1' } as Env
    await expect(
      runGaReports(env, [{ dateRanges: [lastDays(3)], metrics: [{ name: 'screenPageViews' }] }]),
    ).rejects.toBeInstanceOf(GaNotConfiguredError)
  })

  it('signs a service-account token, batches reports, and caches results', async () => {
    const env = { GA_PROPERTY_ID: '487144338', GA_SERVICE_ACCOUNT_JSON: await serviceAccountJson() } as Env
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      if (url.includes('oauth2.googleapis.com')) {
        const assertion = new URLSearchParams(String(init.body)).get('assertion') || ''
        const claims = JSON.parse(atob(assertion.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
        expect(claims.iss).toBe('stats@example.iam.gserviceaccount.com')
        expect(claims.scope).toContain('analytics.readonly')
        return Response.json({ access_token: 'token-1', expires_in: 3600 })
      }
      expect(url).toContain('/properties/487144338:batchRunReports')
      expect(new Headers(init.headers).get('Authorization')).toBe('Bearer token-1')
      const { requests } = JSON.parse(String(init.body)) as { requests: unknown[] }
      return Response.json({
        reports: requests.map((_, i) => ({
          rows: [{ dimensionValues: [{ value: `d${i}` }], metricValues: [{ value: String(i + 10) }] }],
        })),
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const requests = Array.from({ length: 7 }, (_, i) => ({
      dateRanges: [lastDays(i + 1)],
      dimensions: [{ name: 'date' }],
      metrics: [{ name: 'screenPageViews' }],
    }))
    const results = await runGaReports(env, requests)
    expect(results).toHaveLength(7)
    expect(results[0]).toEqual([{ dims: ['d0'], metrics: [10] }])
    expect(results[6]).toEqual([{ dims: ['d1'], metrics: [11] }])
    // 1 token exchange + 2 batches (GA allows 5 reports per batch)
    expect(fetchMock).toHaveBeenCalledTimes(3)

    await runGaReports(env, requests)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })
})

describe('date helpers', () => {
  it('builds inclusive day ranges and converts GA dates', () => {
    expect(lastDays(7)).toEqual({ startDate: '6daysAgo', endDate: 'today' })
    expect(gaDateToIso('20261103')).toBe('2026-11-03')
  })
})
