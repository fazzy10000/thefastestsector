import { slugify } from './slug'

/** Series that get a pillar page. Article URLs stay /{category}/{slug}. */
export const SERIES_PILLARS = [
  { key: 'formula-1', label: 'Formula 1', category: 'formula-1', standings: ['f1'], schedule: ['f1'] },
  { key: 'feeder-series', label: 'Feeder Series', category: 'feeder-series', standings: ['f2', 'f3'], schedule: ['f2', 'f3'] },
  { key: 'formula-e', label: 'Formula E', category: 'formula-e', standings: ['formula-e'], schedule: ['fe'] },
  { key: 'indycar', label: 'IndyCar', category: 'indycar', standings: ['indycar'], schedule: ['indycar'] },
  { key: 'f1-academy', label: 'F1 Academy', category: 'f1-academy', standings: ['f1-academy'], schedule: ['f1-academy'] },
] as const

export type SeriesPillarKey = (typeof SERIES_PILLARS)[number]['key']

/** Second path segments that belong to a pillar, not an article. */
export const PILLAR_SECTIONS = new Set(['drivers', 'teams', 'races', 'standings', 'calendar', 'archive'])

/** Slugs that must never be published as an article. */
export const RESERVED_ARTICLE_SLUGS = new Set([
  ...PILLAR_SECTIONS,
  'results',
  'opinion',
])

export function seriesPillar(key: string) {
  return SERIES_PILLARS.find((series) => series.key === key) ?? null
}

export function isSeriesPillar(key: string): boolean {
  return seriesPillar(key) !== null
}

export function entitySlug(name: string): string {
  return slugify(name)
}

export function isPillarPath(path: string): boolean {
  const parts = path.split('/').filter(Boolean)
  if (!isSeriesPillar(parts[0] || '')) return false
  if (parts.length === 1) return true
  const section = parts[1]
  if ((section === 'drivers' || section === 'teams' || section === 'races') && (parts.length === 2 || parts.length === 3)) {
    return true
  }
  if ((section === 'standings' || section === 'calendar') && parts.length === 2) return true
  if (section === 'archive' && parts.length === 3 && /^\d{4}$/.test(parts[2])) return true
  return false
}

export type PillarCalendarSeries = 'f1' | 'f2' | 'f3' | 'fe' | 'indycar' | 'f1-academy'

/** Calendar row on a series pillar. `name`, `detail`, and `href` stay for older cached payloads. */
export type PillarCalendarEvent = {
  name: string
  detail: string
  href?: string
  id?: string
  circuit?: string
  location?: string
  countryCode?: string
  date?: string
  endDate?: string
  round?: number
  series?: PillarCalendarSeries
}

export type PillarStory = { title: string; href: string }
export type PillarLink = { label: string; href: string }
export type PillarCrumb = { name: string; href: string }

export type PillarView = {
  title: string
  description: string
  crumbs: PillarCrumb[]
  kind: 'series' | 'index' | 'entity' | 'archive' | 'calendar' | 'standings'
  intro?: string
  links?: PillarLink[]
  stories?: PillarStory[]
  items?: { href: string; label: string; detail: string }[]
  events?: PillarCalendarEvent[]
  tables?: {
    heading: string
    rows: { position: number; name: string; detail: string; points: string; href?: string }[]
  }[]
}
