import {
  parseAcademyDrivers,
  parseAcademySeason,
  parseAcademyTeams,
  parseFeDrivers,
  parseFeSeason,
  parseFeTeams,
  parseFeederDrivers,
  parseFeederDriverTeams,
  parseFeederTeams,
  parseIndyCar,
  parseIndyCarSeason,
} from './parse'
import type { SeriesStandings, StandingsSeries } from './types'

export const STANDINGS_SERIES: StandingsSeries[] = ['f2', 'f3', 'f1-academy', 'formula-e', 'indycar']

const REFRESH_AFTER_MS = 60 * 60 * 1000
const RETRY_AFTER_FAILURE_MS = 15 * 60 * 1000

async function fetchHtml(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: {
      Accept: 'text/html',
      'User-Agent': 'Mozilla/5.0 (compatible; TheFastestSectorBot/1.0; +https://thefastestsector.com)',
    },
  })
  if (!res.ok) throw new Error(`${url} returned HTTP ${res.status}`)
  return res.text()
}

async function fetchFeeder(series: 'f2' | 'f3'): Promise<SeriesStandings> {
  const host = series === 'f2' ? 'https://www.fiaformula2.com' : 'https://www.fiaformula3.com'
  const year = new Date().getUTCFullYear()
  const [driversHtml, teamsHtml, rosterHtml] = await Promise.all([
    fetchHtml(`${host}/en/standings/${year}/drivers`),
    fetchHtml(`${host}/en/standings/${year}/teams`),
    // Driver standings omit teams; the roster page maps each driver to theirs.
    fetchHtml(`${host}/en/drivers`).catch(() => ''),
  ])
  const { drivers, round } = parseFeederDrivers(driversHtml, parseFeederDriverTeams(rosterHtml))
  return {
    season: String(year),
    round: String(round),
    drivers,
    constructors: parseFeederTeams(teamsHtml),
    fetchedAt: Date.now(),
    source: `${host}/en/standings/${year}`,
  }
}

async function fetchAcademy(): Promise<SeriesStandings> {
  const base = 'https://www.f1academy.com/Racing-Series/Standings'
  const [driversHtml, teamsHtml] = await Promise.all([
    fetchHtml(`${base}/Driver`),
    fetchHtml(`${base}/Team`),
  ])
  const { drivers, round } = parseAcademyDrivers(driversHtml)
  return {
    season: parseAcademySeason(driversHtml),
    round: String(round),
    drivers,
    constructors: parseAcademyTeams(teamsHtml),
    fetchedAt: Date.now(),
    source: base,
  }
}

async function fetchFormulaE(): Promise<SeriesStandings> {
  const base = 'https://www.fiaformulae.com/en/results-and-standings'
  const [driversHtml, teamsHtml] = await Promise.all([
    fetchHtml(`${base}?tab=drivers`),
    fetchHtml(`${base}?tab=teams`),
  ])
  const { drivers, round } = parseFeDrivers(driversHtml)
  return {
    season: parseFeSeason(driversHtml),
    round: String(round),
    drivers,
    constructors: parseFeTeams(teamsHtml),
    fetchedAt: Date.now(),
    source: base,
  }
}

async function fetchIndyCar(): Promise<SeriesStandings> {
  const url = 'https://www.indycar.com/Standings'
  const html = await fetchHtml(url)
  const { drivers, round } = parseIndyCar(html)
  return {
    season: parseIndyCarSeason(html),
    round: String(round),
    drivers,
    constructors: [],
    fetchedAt: Date.now(),
    source: url,
  }
}

export async function fetchSeriesStandings(series: StandingsSeries): Promise<SeriesStandings> {
  const data =
    series === 'f2' || series === 'f3'
      ? await fetchFeeder(series)
      : series === 'f1-academy'
        ? await fetchAcademy()
        : series === 'formula-e'
          ? await fetchFormulaE()
          : await fetchIndyCar()
  if (data.drivers.length === 0) throw new Error(`No ${series} driver standings found at ${data.source}`)
  return data
}

export async function readStoredStandings(
  db: D1Database,
  series: string,
): Promise<SeriesStandings | null> {
  await ensureStandingsTable(db)
  const row = await db
    .prepare('SELECT data_json FROM standings_snapshot WHERE series = ?')
    .bind(series)
    .first<{ data_json: string }>()
  if (!row) return null
  try {
    return JSON.parse(row.data_json) as SeriesStandings
  } catch {
    return null
  }
}

let standingsTableReady = false

export async function ensureStandingsTable(db: D1Database): Promise<void> {
  if (standingsTableReady) return
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS standings_snapshot (
        series TEXT PRIMARY KEY,
        data_json TEXT NOT NULL,
        fetched_at INTEGER NOT NULL
      )`,
    )
    .run()
  standingsTableReady = true
}

/** `checkedAt` is the last refresh attempt; `data.fetchedAt` the last successful one. */
async function readSnapshot(
  db: D1Database,
  series: StandingsSeries,
): Promise<{ data: SeriesStandings; checkedAt: number } | null> {
  const row = await db
    .prepare('SELECT data_json, fetched_at FROM standings_snapshot WHERE series = ?')
    .bind(series)
    .first<{ data_json: string; fetched_at: number }>()
  if (!row) return null
  try {
    return { data: JSON.parse(row.data_json) as SeriesStandings, checkedAt: row.fetched_at }
  } catch {
    return null
  }
}

/**
 * Last-good standings from D1, refreshed from the official site once they're over an hour old.
 * A failed refresh keeps serving the previous copy; only a series never fetched successfully errors.
 */
export async function getSeriesStandings(
  db: D1Database,
  series: StandingsSeries,
): Promise<{ data: SeriesStandings; stale: boolean }> {
  await ensureStandingsTable(db)
  const snapshot = await readSnapshot(db, series)
  const cached = snapshot?.data ?? null
  if (snapshot && Date.now() - snapshot.checkedAt < REFRESH_AFTER_MS) {
    return { data: snapshot.data, stale: Date.now() - snapshot.data.fetchedAt >= REFRESH_AFTER_MS }
  }
  try {
    const fresh = await fetchSeriesStandings(series)
    await db
      .prepare(
        `INSERT INTO standings_snapshot (series, data_json, fetched_at) VALUES (?, ?, ?)
         ON CONFLICT(series) DO UPDATE SET data_json = excluded.data_json, fetched_at = excluded.fetched_at`,
      )
      .bind(series, JSON.stringify(fresh), fresh.fetchedAt)
      .run()
    return { data: fresh, stale: false }
  } catch (err) {
    if (cached) {
      console.error(`standings refresh failed for ${series}`, err)
      await db
        .prepare('UPDATE standings_snapshot SET fetched_at = ? WHERE series = ?')
        .bind(Date.now() - REFRESH_AFTER_MS + RETRY_AFTER_FAILURE_MS, series)
        .run()
      return { data: cached, stale: true }
    }
    throw err
  }
}
