import { articlePublicPath } from './routing'
import { sortEventsChronologically } from './schedule/status'
import { readScheduleSnapshot } from './schedule/sync'
import type { ScheduleEvent } from './schedule/types'
import { getF1Standings } from './standings/f1'
import { getSeriesStandings, readStoredStandings } from './standings/index'
import type { SeriesStandings, StandingsSeries } from './standings/types'
import type { Env } from './env'
import {
  SERIES_PILLARS,
  entitySlug,
  isPillarPath,
  seriesPillar,
  type PillarStory,
  type PillarView,
  type SeriesPillarKey,
} from '../src/lib/pillars'

const STANDING_LABEL: Record<string, string> = {
  f1: 'Formula 1',
  f2: 'Formula 2',
  f3: 'Formula 3',
  'f1-academy': 'F1 Academy',
  'formula-e': 'Formula E',
  indycar: 'IndyCar',
}

type Person = { name: string; team: string; points: number; position: number; table: string }

/** Latest published rows in one category. Matching happens in the Worker, not with LIKE. */
export const STORY_CANDIDATE_SQL = `SELECT title, category, slug, excerpt, tags_json FROM articles
     WHERE status = 'published' AND category = ?
     ORDER BY published_at DESC LIMIT 40`

/** Same bound when a page has no article category, so the published_at index still stops the scan. */
export const STORY_RECENT_SQL = `SELECT title, category, slug, excerpt, tags_json FROM articles
     WHERE status = 'published'
     ORDER BY published_at DESC LIMIT 40`

type StoryCandidate = {
  title: string
  category: string
  slug: string
  excerpt: string
  tags_json: string
}

function mentions(row: StoryCandidate, name: string): boolean {
  const last = name.trim().split(/\s+/).pop() || name
  const terms = last.length >= 4 && last.toLowerCase() !== name.toLowerCase() ? [name, last] : [name]
  const hay = `${row.title}\n${row.excerpt}\n${row.tags_json}`.toLowerCase()
  return terms.some((term) => hay.includes(term.toLowerCase()))
}

async function storiesAbout(env: Env, category: string | null, name: string): Promise<PillarStory[]> {
  const query = category
    ? env.DB.prepare(STORY_CANDIDATE_SQL).bind(category)
    : env.DB.prepare(STORY_RECENT_SQL)
  const rows = await query.all<StoryCandidate>()
  return (rows.results ?? [])
    .filter((row) => mentions(row, name))
    .slice(0, 12)
    .map((row) => ({
      title: row.title,
      href: articlePublicPath(row.category, row.slug),
    }))
}

async function latestStories(env: Env, category: string): Promise<PillarStory[]> {
  const rows = await env.DB.prepare(
    `SELECT title, category, slug FROM articles
     WHERE status = 'published' AND category = ?
     ORDER BY published_at DESC LIMIT 12`,
  )
    .bind(category)
    .all<{ title: string; category: string; slug: string }>()
  return (rows.results ?? []).map((row) => ({
    title: row.title,
    href: articlePublicPath(row.category, row.slug),
  }))
}

async function yearStories(env: Env, category: string, year: number): Promise<PillarStory[]> {
  const start = Date.UTC(year, 0, 1)
  const end = Date.UTC(year + 1, 0, 1)
  const rows = await env.DB.prepare(
    `SELECT title, category, slug FROM articles
     WHERE status = 'published' AND category = ? AND published_at >= ? AND published_at < ?
     ORDER BY published_at DESC LIMIT 40`,
  )
    .bind(category, start, end)
    .all<{ title: string; category: string; slug: string }>()
  return (rows.results ?? []).map((row) => ({
    title: row.title,
    href: articlePublicPath(row.category, row.slug),
  }))
}

async function loadTable(env: Env, key: string, refresh: boolean): Promise<SeriesStandings | null> {
  if (key === 'f1') {
    if (!refresh) return readStoredStandings(env.DB, 'f1')
    try {
      return await getF1Standings(env.DB)
    } catch (err) {
      console.error('f1 standings', err instanceof Error ? err.message : err)
      return readStoredStandings(env.DB, 'f1')
    }
  }
  if (!refresh) return readStoredStandings(env.DB, key)
  try {
    const { data } = await getSeriesStandings(env.DB, key as StandingsSeries)
    return data
  } catch {
    return readStoredStandings(env.DB, key)
  }
}

function people(data: SeriesStandings | null, table: string): Person[] {
  if (!data) return []
  return data.drivers.map((driver) => ({
    name: driver.name,
    team: driver.team,
    points: driver.points,
    position: driver.position,
    table,
  }))
}

function teamsOf(data: SeriesStandings | null, table: string): Person[] {
  if (!data) return []
  return data.constructors.map((team) => ({
    name: team.name,
    team: table,
    points: team.points,
    position: team.position,
    table,
  }))
}

async function eventsFor(env: Env, scheduleKeys: readonly string[]): Promise<ScheduleEvent[]> {
  const snapshot = await readScheduleSnapshot(env.DB)
  return snapshot.events.filter((event) => scheduleKeys.includes(event.series))
}

function raceSlug(event: ScheduleEvent): string {
  const year = event.date.slice(0, 4) || 'race'
  return `${year}-${entitySlug(event.name) || `round-${event.round}`}`
}

export async function resolvePillar(env: Env, path: string, refresh = false): Promise<PillarView | null> {
  const circuit = path.match(/^\/circuits\/([^/]+)$/)
  if (circuit) return resolveCircuit(env, decodeURIComponent(circuit[1]))
  if (!isPillarPath(path)) return null

  const parts = path.split('/').filter(Boolean)
  const series = seriesPillar(parts[0])
  if (!series) return null
  const home = `/${series.key}`
  const crumbs = [
    { name: 'Home', href: '/' },
    { name: series.label, href: home },
  ]

  if (parts.length === 1) {
    const stories = await latestStories(env, series.category)
    return {
      kind: 'series',
      title: series.label,
      description: `${series.label} news, standings, calendar, drivers and teams from The Fastest Sector.`,
      crumbs,
      intro: `The latest ${series.label} coverage, with links into the championship, the calendar and the stories.`,
      links: [
        { label: 'News', href: `/category/${series.category}` },
        { label: 'Standings', href: `${home}/standings` },
        { label: 'Calendar', href: `${home}/calendar` },
        { label: 'Drivers', href: `${home}/drivers` },
        { label: 'Teams', href: `${home}/teams` },
        { label: 'Races', href: `${home}/races` },
      ],
      stories,
    }
  }

  const section = parts[1]
  const tables = await Promise.all(
    series.standings.map(async (key) => ({
      key,
      label: STANDING_LABEL[key] || series.label,
      data: await loadTable(env, key, refresh),
    })),
  )

  if (section === 'standings') {
    return {
      kind: 'standings',
      title: `${series.label} standings`,
      description: `Current ${series.label} championship standings.`,
      crumbs: [...crumbs, { name: 'Standings', href: `${home}/standings` }],
      tables: tables.map((table) => ({
        heading: table.label,
        rows: people(table.data, table.label).map((driver) => ({
          position: driver.position,
          name: driver.name,
          detail: driver.team,
          points: String(driver.points),
          href: `${home}/drivers/${entitySlug(driver.name)}`,
        })),
      })),
    }
  }

  if (section === 'calendar') {
    const races = await eventsFor(env, series.schedule)
    return {
      kind: 'calendar',
      title: `${series.label} calendar`,
      description: `The ${series.label} race calendar.`,
      crumbs: [...crumbs, { name: 'Calendar', href: `${home}/calendar` }],
      events: sortEventsChronologically(races).map((event) => ({
        name: event.name,
        detail: [event.circuit, event.date].filter(Boolean).join(' · '),
        href: `${home}/races/${raceSlug(event)}`,
        id: event.id,
        circuit: event.circuit,
        location: event.location,
        countryCode: event.countryCode,
        date: event.date,
        endDate: event.endDate,
        round: event.round,
        series: event.series,
      })),
    }
  }

  if (section === 'drivers' && parts.length === 2) {
    const items = tables.flatMap((table) =>
      people(table.data, table.label).map((driver) => ({
        href: `${home}/drivers/${entitySlug(driver.name)}`,
        label: driver.name,
        detail: `${table.label} · ${driver.team || 'Independent'} · ${driver.points} pts`,
      })),
    )
    return {
      kind: 'index',
      title: `${series.label} drivers`,
      description: `Drivers in the current ${series.label} championship.`,
      crumbs: [...crumbs, { name: 'Drivers', href: `${home}/drivers` }],
      items,
    }
  }

  if (section === 'drivers' && parts.length === 3) {
    const slug = parts[2].toLowerCase()
    const match = tables
      .flatMap((table) => people(table.data, table.label).map((driver) => ({ ...driver, label: table.label })))
      .find((driver) => entitySlug(driver.name) === slug)
    if (!match) return null
    const teamSlug = entitySlug(match.team)
    return {
      kind: 'entity',
      title: match.name,
      description: `${match.name} in the ${series.label} championship, with related stories from The Fastest Sector.`,
      crumbs: [...crumbs, { name: 'Drivers', href: `${home}/drivers` }, { name: match.name, href: `${home}/drivers/${slug}` }],
      intro: match.team ? `${match.label} · ${match.team}` : match.label,
      links: [
        { label: series.label, href: home },
        { label: 'All drivers', href: `${home}/drivers` },
        ...(teamSlug ? [{ label: match.team, href: `${home}/teams/${teamSlug}` }] : []),
        { label: 'News', href: `/category/${series.category}` },
      ],
      stories: await storiesAbout(env, series.category, match.name),
    }
  }

  if (section === 'teams' && parts.length === 2) {
    const items = tables.flatMap((table) =>
      teamsOf(table.data, table.label).map((team) => ({
        href: `${home}/teams/${entitySlug(team.name)}`,
        label: team.name,
        detail: `${table.label} · ${team.points} pts`,
      })),
    )
    return {
      kind: 'index',
      title: `${series.label} teams`,
      description: `Teams in the current ${series.label} championship.`,
      crumbs: [...crumbs, { name: 'Teams', href: `${home}/teams` }],
      items,
    }
  }

  if (section === 'teams' && parts.length === 3) {
    const slug = parts[2].toLowerCase()
    const match = tables
      .flatMap((table) => teamsOf(table.data, table.label))
      .find((team) => entitySlug(team.name) === slug)
    if (!match) return null
    const drivers = tables.flatMap((table) =>
      people(table.data, table.label).filter((driver) => entitySlug(driver.team) === slug),
    )
    return {
      kind: 'entity',
      title: match.name,
      description: `${match.name} in the ${series.label} championship, with related stories from The Fastest Sector.`,
      crumbs: [...crumbs, { name: 'Teams', href: `${home}/teams` }, { name: match.name, href: `${home}/teams/${slug}` }],
      intro: `${match.table} · ${match.points} points`,
      links: [
        { label: series.label, href: home },
        { label: 'All teams', href: `${home}/teams` },
        ...drivers.map((driver) => ({ label: driver.name, href: `${home}/drivers/${entitySlug(driver.name)}` })),
        { label: 'News', href: `/category/${series.category}` },
      ],
      stories: await storiesAbout(env, series.category, match.name),
    }
  }

  if (section === 'races' && parts.length === 2) {
    const races = await eventsFor(env, series.schedule)
    return {
      kind: 'index',
      title: `${series.label} races`,
      description: `Race weekends on the ${series.label} calendar.`,
      crumbs: [...crumbs, { name: 'Races', href: `${home}/races` }],
      items: races.map((event) => ({
        href: `${home}/races/${raceSlug(event)}`,
        label: event.name,
        detail: [event.circuit, event.date].filter(Boolean).join(' · '),
      })),
    }
  }

  if (section === 'races' && parts.length === 3) {
    const races = await eventsFor(env, series.schedule)
    const event = races.find((item) => raceSlug(item) === parts[2].toLowerCase())
    if (!event) return null
    const circuitSlug = entitySlug(event.circuit)
    return {
      kind: 'entity',
      title: event.name,
      description: `${event.name} on the ${series.label} calendar.`,
      crumbs: [...crumbs, { name: 'Races', href: `${home}/races` }, { name: event.name, href: `${home}/races/${parts[2]}` }],
      intro: [event.circuit, event.location, event.date].filter(Boolean).join(' · '),
      links: [
        { label: series.label, href: home },
        { label: 'Calendar', href: `${home}/calendar` },
        ...(circuitSlug ? [{ label: event.circuit, href: `/circuits/${circuitSlug}` }] : []),
        { label: 'News', href: `/category/${series.category}` },
      ],
      stories: await storiesAbout(env, series.category, event.name.replace(/ grand prix$/i, '')),
    }
  }

  if (section === 'archive') {
    const year = Number(parts[2])
    if (!Number.isInteger(year) || year < 1990 || year > 2100) return null
    const stories = await yearStories(env, series.category, year)
    if (stories.length === 0) return null
    return {
      kind: 'archive',
      title: `${series.label} ${year}`,
      description: `${series.label} stories published in ${year}.`,
      crumbs: [...crumbs, { name: String(year), href: `${home}/archive/${year}` }],
      stories,
    }
  }

  return null
}

async function resolveCircuit(env: Env, slug: string): Promise<PillarView | null> {
  const snapshot = await readScheduleSnapshot(env.DB)
  const events = snapshot.events.filter((event) => entitySlug(event.circuit) === slug.toLowerCase())
  if (events.length === 0) return null
  const name = events[0].circuit
  const stories = await storiesAbout(env, null, name)
  return {
    kind: 'entity',
    title: name,
    description: `Race weekends at ${name}.`,
    crumbs: [
      { name: 'Home', href: '/' },
      { name: name, href: `/circuits/${slug}` },
    ],
    intro: events[0].location || '',
    links: events.slice(0, 8).map((event) => {
      const series = seriesFromSchedule(event.series)
      return {
        label: event.name,
        href: series ? `/${series}/races/${raceSlug(event)}` : '/schedule',
      }
    }),
    stories,
  }
}

function seriesFromSchedule(series: string): SeriesPillarKey | null {
  if (series === 'f1') return 'formula-1'
  if (series === 'f2' || series === 'f3') return 'feeder-series'
  if (series === 'fe') return 'formula-e'
  if (series === 'indycar') return 'indycar'
  if (series === 'f1-academy') return 'f1-academy'
  return null
}

const PILLAR_CACHE_SECONDS = 600

/** Finished pillar JSON, shared by the HTML prerender and GET /api/pillar. */
export async function cachedResolvePillar(
  env: Env,
  path: string,
  ctx?: Pick<ExecutionContext, 'waitUntil'>,
): Promise<PillarView | null> {
  const cache = caches.default
  const key = new Request(
    `https://thefastestsector.com/__cache/pillar?path=${encodeURIComponent(path)}`,
  )
  const hit = await cache.match(key)
  if (hit) {
    if (hit.status !== 200) return null
    return hit.json() as Promise<PillarView>
  }
  const view = await resolvePillar(env, path, false)
  const stored = new Response(view ? JSON.stringify(view) : '', {
    status: view ? 200 : 404,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': `public, max-age=${PILLAR_CACHE_SECONDS}`,
    },
  })
  const put = cache.put(key, stored.clone()).catch((err) => {
    console.error('pillar cache', err)
  })
  if (ctx) ctx.waitUntil(put)
  return view
}

export async function listPillarPaths(env: Env): Promise<string[]> {
  const paths = new Set<string>()
  const snapshot = await readScheduleSnapshot(env.DB)
  for (const series of SERIES_PILLARS) {
    const home = `/${series.key}`
    paths.add(home)
    paths.add(`${home}/standings`)
    paths.add(`${home}/calendar`)
    paths.add(`${home}/drivers`)
    paths.add(`${home}/teams`)
    paths.add(`${home}/races`)
    const schedule = series.schedule as readonly string[]
    for (const key of series.standings) {
      const table = await readStoredStandings(env.DB, key)
      for (const driver of table?.drivers ?? []) {
        const slug = entitySlug(driver.name)
        if (slug) paths.add(`${home}/drivers/${slug}`)
      }
      for (const team of table?.constructors ?? []) {
        const slug = entitySlug(team.name)
        if (slug) paths.add(`${home}/teams/${slug}`)
      }
    }
    for (const event of snapshot.events) {
      if (!schedule.includes(event.series)) continue
      paths.add(`${home}/races/${raceSlug(event)}`)
    }
    const years = await env.DB.prepare(
      `SELECT DISTINCT strftime('%Y', published_at / 1000, 'unixepoch') AS year
       FROM articles WHERE status = 'published' AND category = ? AND published_at IS NOT NULL`,
    )
      .bind(series.category)
      .all<{ year: string }>()
    for (const row of years.results ?? []) {
      if (row.year) paths.add(`${home}/archive/${row.year}`)
    }
  }
  for (const event of snapshot.events) {
    const slug = entitySlug(event.circuit)
    if (slug) paths.add(`/circuits/${slug}`)
  }
  return [...paths]
}
