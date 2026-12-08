import {
  buildAdsTxt,
  injectAdsenseHead,
  isValidAdUnitId,
  isValidPublisherId,
  mergeAdsConfig,
  validateAdsConfigInput,
} from '../src/lib/adsense'
import { DEFAULT_ADS_CONFIG } from '../src/lib/contracts'
import type { AdsConfig } from '../src/lib/types'
import type { Env } from './env'

export {
  buildAdsTxt,
  injectAdsenseHead,
  isValidAdUnitId,
  isValidPublisherId,
  mergeAdsConfig,
  validateAdsConfigInput,
}

export async function getAdsConfig(env: Env): Promise<AdsConfig> {
  if (typeof env.DB?.prepare !== 'function') return structuredClone(DEFAULT_ADS_CONFIG)
  const row = await env.DB.prepare('SELECT data_json FROM settings WHERE id = ?')
    .bind('ads')
    .first<{ data_json: string }>()
  if (!row?.data_json) return structuredClone(DEFAULT_ADS_CONFIG)
  try {
    return mergeAdsConfig(JSON.parse(row.data_json))
  } catch {
    return structuredClone(DEFAULT_ADS_CONFIG)
  }
}

export async function getAdsensePublisherId(env: Env): Promise<string> {
  const config = await getAdsConfig(env)
  return isValidPublisherId(config.publisherId) ? config.publisherId : ''
}
