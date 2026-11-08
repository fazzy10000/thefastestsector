import type { ConstructorStanding, DriverStanding } from './types'

/** Concatenated React Server Components payload of a Next.js app-router page. */
export function nextFlightPayload(html: string): string {
  let payload = ''
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\[\s\S])*")\]\)/g)) {
    try {
      payload += JSON.parse(m[1]) as string
    } catch {
      // skip malformed chunk
    }
  }
  return payload
}

/** `__NEXT_DATA__` JSON text of a Next.js pages-router page. */
export function nextDataText(html: string): string {
  return html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? ''
}

/** Parses the JSON array that follows the first `"key":[` in `text`. */
export function extractJsonArray(text: string, key: string): unknown[] | null {
  const start = text.indexOf(`"${key}":[`)
  if (start === -1) return null
  const open = start + key.length + 3
  let depth = 0
  let inString = false
  for (let i = open; i < text.length; i++) {
    const ch = text[i]
    if (inString) {
      if (ch === '\\') i++
      else if (ch === '"') inString = false
    } else if (ch === '"') inString = true
    else if (ch === '[' || ch === '{') depth++
    else if (ch === ']' || ch === '}') {
      depth--
      if (depth === 0) {
        try {
          const value = JSON.parse(text.slice(open, i + 1))
          return Array.isArray(value) ? value : null
        } catch {
          return null
        }
      }
    }
  }
  return null
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
}

function cellText(html: string): string {
  return decodeEntities(
    html
      .replace(/<svg[\s\S]*?<\/svg>/g, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  )
}

function tableRows(html: string): string[][] {
  return [...html.matchAll(/<tr[\s\S]*?<\/tr>/g)].map((row) =>
    [...row[0].matchAll(/<(td|th)[^>]*>([\s\S]*?)<\/\1>/g)].map((c) => c[2]),
  )
}

const UPPER_WORDS = new Set(['DS', 'TCS', 'ERT', 'NIO', 'ABB', 'BMW', 'USA'])

/** "PORSCHE FORMULA E TEAM" → "Porsche Formula E Team" (some sources publish team names in caps). */
export function titleCaseTeam(name: string): string {
  if (name !== name.toUpperCase()) return name
  return name
    .split(' ')
    .map((w) => (UPPER_WORDS.has(w) || w.length <= 1 ? w : w[0] + w.slice(1).toLowerCase()))
    .join(' ')
}

/** Rounds that have at least one scored (non-null) race, from a per-round points matrix. */
function completedRounds(points: unknown): number {
  if (!Array.isArray(points)) return 0
  return points.filter((r) => Array.isArray(r) && r.some((v) => v !== null)).length
}

// --- FIA Formula 2 / Formula 3 (fiaformula2.com, fiaformula3.com) ---

type FeederDriverRow = {
  displayPosition?: string
  championshipPoints?: number
  driverReference?: string
  driverTLA?: string
  driverFirstName?: string
  driverLastName?: string
  points?: unknown
}

type FeederTeamRow = {
  displayPosition?: string
  championshipPoints?: number
  teamName?: string
}

/** Driver reference (e.g. "RAFCAM01") → team name, from the series' /en/drivers page. */
export function parseFeederDriverTeams(html: string): Map<string, string> {
  const payload = nextFlightPayload(html)
  const teams = new Map<string, string>()
  const re =
    /"children":"([^"]+)"\}\],\["\$","span",null,\{"className":"[A-Za-z0-9]+_number","children":\["\$","img",null,\{"src":"[^"]*?\/common\/f[23]\/\d{4}\/[^/"]+\/([a-z0-9]+)\//g
  for (const m of payload.matchAll(re)) teams.set(m[2].toUpperCase(), titleCaseTeam(m[1]))
  return teams
}

export function parseFeederDrivers(
  html: string,
  teamsByRef: Map<string, string> = new Map(),
): { drivers: DriverStanding[]; round: number } {
  const rows = (extractJsonArray(nextFlightPayload(html), 'standings') ?? []) as FeederDriverRow[]
  const drivers = rows
    .filter((r) => r.driverLastName)
    .map((r) => ({
      position: Number(r.displayPosition) || 0,
      name: `${r.driverFirstName ?? ''} ${r.driverLastName ?? ''}`.trim(),
      team: teamsByRef.get(String(r.driverReference ?? '').toUpperCase()) ?? '',
      nationality: '',
      points: Number(r.championshipPoints) || 0,
      wins: null,
      code: r.driverTLA ?? '',
    }))
  return { drivers, round: completedRounds(rows[0]?.points) }
}

export function parseFeederTeams(html: string): ConstructorStanding[] {
  const rows = (extractJsonArray(nextFlightPayload(html), 'standings') ?? []) as FeederTeamRow[]
  return rows
    .filter((r) => r.teamName)
    .map((r) => ({
      position: Number(r.displayPosition) || 0,
      name: titleCaseTeam(r.teamName ?? ''),
      nationality: '',
      points: Number(r.championshipPoints) || 0,
      wins: null,
    }))
}

// --- F1 Academy (f1academy.com) ---

type AcademyRow = {
  Position?: number
  TLA?: string
  FullName?: string
  DisplayName?: string
  CountryCode?: string
  TeamName?: string
  TotalPoints?: number
  RacePoints?: unknown
}

export function parseAcademySeason(html: string): string {
  return nextDataText(html).match(/"Season":"(\d{4})/)?.[1] ?? ''
}

export function parseAcademyDrivers(html: string): { drivers: DriverStanding[]; round: number } {
  const rows = (extractJsonArray(nextDataText(html), 'Standings') ?? []) as AcademyRow[]
  const drivers = rows
    .filter((r) => r.FullName || r.DisplayName)
    .map((r) => ({
      position: Number(r.Position) || 0,
      name: (r.FullName || r.DisplayName || '').replace(/\s+/g, ' ').trim(),
      team: r.TeamName ?? '',
      nationality: r.CountryCode ?? '',
      points: Number(r.TotalPoints) || 0,
      wins: null,
      code: r.TLA ?? '',
    }))
  return { drivers, round: completedRounds(rows[0]?.RacePoints) }
}

export function parseAcademyTeams(html: string): ConstructorStanding[] {
  const rows = (extractJsonArray(nextDataText(html), 'Standings') ?? []) as AcademyRow[]
  return rows
    .filter((r) => r.FullName || r.DisplayName)
    .map((r) => ({
      position: Number(r.Position) || 0,
      name: (r.FullName || r.DisplayName || '').trim(),
      nationality: r.CountryCode ?? '',
      points: Number(r.TotalPoints) || 0,
      wins: null,
    }))
}

// --- Formula E (fiaformulae.com results-and-standings, server-rendered tables) ---

export function parseFeSeason(html: string): string {
  return html.match(/<title>[^<]*?Season \d+ - (\d{4}-\d{2})/)?.[1] ?? ''
}

function feRound(html: string): number {
  return Math.max(0, ...[...html.matchAll(/\bRD(\d+)\b/g)].map((m) => Number(m[1])))
}

export function parseFeDrivers(html: string): { drivers: DriverStanding[]; round: number } {
  const drivers: DriverStanding[] = []
  for (const cells of tableRows(html)) {
    if (cells.length < 4) continue
    const position = Number(cellText(cells[0]))
    const name = cellText(cells[1].match(/<a [^>]*href="\/en\/drivers\/[^"]*"[^>]*>([\s\S]*?)<\/a>/)?.[1] ?? '')
    if (!position || !name) continue
    const team = cellText(cells[2])
    const nationality = cellText(cells[1]).slice(name.length).trim().match(/^[A-Z]{3}\b/)?.[0] ?? ''
    drivers.push({
      position,
      name,
      team: titleCaseTeam(team),
      nationality,
      points: Number(cellText(cells[cells.length - 1])) || 0,
      wins: null,
      code: '',
    })
  }
  return { drivers, round: feRound(html) }
}

export function parseFeTeams(html: string): ConstructorStanding[] {
  const teams: ConstructorStanding[] = []
  for (const cells of tableRows(html)) {
    if (cells.length < 3) continue
    const position = Number(cellText(cells[0]))
    const name = cellText(cells[1])
    if (!position || !name) continue
    teams.push({
      position,
      name: titleCaseTeam(name),
      nationality: '',
      points: Number(cellText(cells[cells.length - 1])) || 0,
      wins: null,
    })
  }
  return teams
}

// --- IndyCar (indycar.com/Standings) ---

type IndyDriverData = {
  rank?: number
  wins?: number
  points?: number
  firstName?: string
  lastName?: string
  countryAbbreviation?: string
}

export function parseIndyCarSeason(html: string): string {
  return html.match(/\/IndyCar\/Cars\/(\d{4})\//)?.[1] ?? ''
}

export function parseIndyCar(html: string): { drivers: DriverStanding[]; round: number } {
  const drivers: DriverStanding[] = []
  let round = 0
  for (const cells of tableRows(html)) {
    const raw = cells.join('').match(/data-driver-data='([^']*)'/)?.[1]
    if (!raw) continue
    let data: IndyDriverData
    try {
      data = JSON.parse(decodeEntities(raw)) as IndyDriverData
    } catch {
      continue
    }
    const position = Number(data.rank) || 0
    // The page holds several tables (rookies, awards…); the championship table comes first.
    if (drivers.length && position < drivers[drivers.length - 1].position) break
    const team =
      cells.join('').match(/data-table-team-img-container[\s\S]*?alt="([^"]*?)\s*Logo\s*"/)?.[1] ?? ''
    // Columns: Rank, No., Driver, Team, Engine, Points, Behind, Starts, …
    const starts = Number(cellText(cells[7] ?? ''))
    if (starts > round) round = starts
    drivers.push({
      position,
      name: `${data.firstName ?? ''} ${data.lastName ?? ''}`.trim(),
      team: decodeEntities(team.trim()),
      nationality: data.countryAbbreviation ?? '',
      points: Number(data.points) || 0,
      wins: Number.isFinite(data.wins) ? Number(data.wins) : null,
      code: '',
    })
  }
  return { drivers, round }
}
