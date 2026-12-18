export type UserRole = 'admin' | 'editor' | 'author' | 'seo'

export interface Env {
  DB: D1Database
  IMAGES: R2Bucket
  ASSETS: Fetcher
  R2_PUBLIC_URL: string
  SESSION_SECRET: string
  APP_ENV?: string
  RESEND_API_KEY?: string
  NEWSLETTER_FROM?: string
  NEWSLETTER_ALLOW_DEMO_SEND?: string
  NEWSLETTER_DEV_KEY?: string
  GA_PROPERTY_ID?: string
  /** Service account key JSON with Viewer access on the GA4 property. */
  GA_SERVICE_ACCOUNT_JSON?: string
  /** Zone whose public cache is purged when an article, author, quiz, or setting changes. */
  CACHE_ZONE_ID?: string
  /** API token with Zone.Cache Purge only. Absent until a live purge has been proven. */
  CACHE_PURGE_TOKEN?: string
  /** Set to "1" only after a live tag purge is shown to drop a saved page. */
  CACHE_PURGE_PROVEN?: string
  /** Incoming webhook for the internal channel. Absent on staging and until production is connected. */
  SLACK_ARTICLE_WEBHOOK_URL?: string
  /** Incoming webhook for the public Discord articles channel. Absent on staging and until production is connected. */
  DISCORD_ARTICLE_WEBHOOK_URL?: string
}

export interface SessionUser {
  id: string
  email: string
  displayName: string
  role: UserRole
}

export const COOKIE_NAME = 'tfs_session'
export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14
