import { fetchF1Standings } from '../../src/lib/standingsApi'
import { ensureStandingsTable } from './index'
import type { SeriesStandings } from './types'

const REFRESH_AFTER_MS = 60 * 60 * 1000
const SERIES = 'f1'

/** Jolpica standings, cached in the same snapshot table as the other series. */
export async function getF1Standings(db: D1Database): Promise<SeriesStandings> {
  await ensureStandingsTable(db)
  const row = await db
    .prepare('SELECT data_json, fetched_at FROM standings_snapshot WHERE series = ?')
    .bind(SERIES)
    .first<{ data_json: string; fetched_at: number }>()
  const cached = row ? (JSON.parse(row.data_json) as SeriesStandings) : null
  if (row && Date.now() - row.fetched_at < REFRESH_AFTER_MS && cached) return cached

  try {
    const freshRaw = await fetchF1Standings()
    const fresh: SeriesStandings = {
      season: freshRaw.season,
      round: freshRaw.round,
      drivers: freshRaw.drivers,
      constructors: freshRaw.constructors,
      fetchedAt: freshRaw.fetchedAt,
      source: 'https://api.jolpi.ca/ergast/f1/current',
    }
    await db
      .prepare(
        `INSERT INTO standings_snapshot (series, data_json, fetched_at) VALUES (?, ?, ?)
         ON CONFLICT(series) DO UPDATE SET data_json = excluded.data_json, fetched_at = excluded.fetched_at`,
      )
      .bind(SERIES, JSON.stringify(fresh), fresh.fetchedAt)
      .run()
    return fresh
  } catch (err) {
    if (cached) return cached
    throw err
  }
}
