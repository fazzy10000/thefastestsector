import type { Env } from './env'

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const DATA_API = 'https://analyticsdata.googleapis.com/v1beta'
const SCOPE = 'https://www.googleapis.com/auth/analytics.readonly'
const REPORT_TTL_MS = 5 * 60_000

/** Earliest date the GA4 Data API accepts; used for "all time" ranges. */
export const GA_EPOCH = '2015-08-14'

type ServiceAccount = { client_email: string; private_key: string }

export type GaFilterExpression = Record<string, unknown>

export type GaReportRequest = {
  dateRanges: { startDate: string; endDate: string; name?: string }[]
  metrics: { name: string }[]
  dimensions?: { name: string }[]
  dimensionFilter?: GaFilterExpression
  orderBys?: Record<string, unknown>[]
  limit?: number
}

export type GaRow = { dims: string[]; metrics: number[] }

export class GaNotConfiguredError extends Error {}

let cachedToken: { value: string; expiresAt: number } | null = null
const reportCache = new Map<string, { at: number; rows: GaRow[] }>()

function base64Url(input: ArrayBuffer | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input)
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function readServiceAccount(env: Env): ServiceAccount {
  if (!env.GA_SERVICE_ACCOUNT_JSON || !env.GA_PROPERTY_ID) {
    throw new GaNotConfiguredError(
      'Google Analytics is not connected. Set GA_PROPERTY_ID and the GA_SERVICE_ACCOUNT_JSON secret.',
    )
  }
  const sa = JSON.parse(env.GA_SERVICE_ACCOUNT_JSON) as Partial<ServiceAccount>
  if (!sa.client_email || !sa.private_key) {
    throw new GaNotConfiguredError('GA_SERVICE_ACCOUNT_JSON is not a service account key file.')
  }
  return { client_email: sa.client_email, private_key: sa.private_key }
}

async function accessToken(env: Env): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value
  const sa = readServiceAccount(env)
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey(
    'pkcs8',
    der,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const now = Math.floor(Date.now() / 1000)
  const unsigned = `${base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64Url(
    JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 }),
  )}`
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned))
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${base64Url(signature)}`,
    }),
  })
  const data = (await res.json()) as { access_token?: string; expires_in?: number; error_description?: string }
  if (!res.ok || !data.access_token) {
    throw new Error(`Google token exchange failed: ${data.error_description || res.status}`)
  }
  cachedToken = { value: data.access_token, expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000 }
  return cachedToken.value
}

/** Runs up to 5 reports in one GA4 batchRunReports call; results are cached per isolate for 5 minutes. */
export async function runGaReports(env: Env, requests: GaReportRequest[]): Promise<GaRow[][]> {
  const cacheKeys = requests.map((r) => JSON.stringify(r))
  const results: (GaRow[] | null)[] = cacheKeys.map((k) => {
    const hit = reportCache.get(k)
    return hit && Date.now() - hit.at < REPORT_TTL_MS ? hit.rows : null
  })
  const missing = results.flatMap((r, i) => (r ? [] : [i]))
  for (let start = 0; start < missing.length; start += 5) {
    const chunk = missing.slice(start, start + 5)
    const res = await fetch(`${DATA_API}/properties/${env.GA_PROPERTY_ID}:batchRunReports`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await accessToken(env)}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ requests: chunk.map((i) => requests[i]) }),
    })
    const data = (await res.json()) as {
      reports?: {
        rows?: { dimensionValues?: { value: string }[]; metricValues?: { value: string }[] }[]
      }[]
      error?: { message?: string }
    }
    if (!res.ok) throw new Error(`Google Analytics request failed: ${data.error?.message || res.status}`)
    chunk.forEach((reqIndex, j) => {
      const rows = (data.reports?.[j]?.rows || []).map((row) => ({
        dims: (row.dimensionValues || []).map((d) => d.value),
        metrics: (row.metricValues || []).map((m) => Number(m.value) || 0),
      }))
      results[reqIndex] = rows
      reportCache.set(cacheKeys[reqIndex], { at: Date.now(), rows })
    })
  }
  return results as GaRow[][]
}

/** Live-site traffic only: excludes the old WordPress staging host, local dev, and staff admin pages. */
export const SITE_TRAFFIC_FILTER: GaFilterExpression = {
  andGroup: {
    expressions: [
      {
        filter: {
          fieldName: 'hostName',
          inListFilter: { values: ['thefastestsector.com', 'www.thefastestsector.com'] },
        },
      },
      {
        notExpression: {
          filter: {
            fieldName: 'pagePath',
            stringFilter: { matchType: 'BEGINS_WITH', value: '/admin' },
          },
        },
      },
    ],
  },
}

/** Date range covering the last `days` days including today. */
export function lastDays(days: number, name?: string) {
  return { startDate: `${days - 1}daysAgo`, endDate: 'today', ...(name ? { name } : {}) }
}

/** GA returns dates as YYYYMMDD. */
export function gaDateToIso(value: string): string {
  return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`
}
