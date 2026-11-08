export type StandingsSeries = 'f2' | 'f3' | 'f1-academy' | 'formula-e' | 'indycar'

export interface DriverStanding {
  position: number
  name: string
  team: string
  nationality: string
  points: number
  /** null when the source doesn't publish wins */
  wins: number | null
  code: string
}

export interface ConstructorStanding {
  position: number
  name: string
  nationality: string
  points: number
  wins: number | null
}

export interface SeriesStandings {
  season: string
  round: string
  drivers: DriverStanding[]
  constructors: ConstructorStanding[]
  fetchedAt: number
  source: string
}
