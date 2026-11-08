import { describe, expect, it } from 'vitest'
import {
  extractJsonArray,
  parseAcademyDrivers,
  parseAcademySeason,
  parseFeDrivers,
  parseFeSeason,
  parseFeTeams,
  parseFeederDrivers,
  parseFeederDriverTeams,
  parseFeederTeams,
  parseIndyCar,
  titleCaseTeam,
} from './parse'

/** Wraps text as a Next.js app-router flight chunk, split in two like the real pages. */
function flight(text: string): string {
  const mid = Math.floor(text.length / 2)
  return [text.slice(0, mid), text.slice(mid)]
    .map((part) => `<script>self.__next_f.push([1,${JSON.stringify(part)}])</script>`)
    .join('')
}

describe('extractJsonArray', () => {
  it('handles brackets inside strings and nested arrays', () => {
    const text = 'x {"standings":[{"name":"A ] [ B","points":[[1,null],[2]]}],"other":1}'
    expect(extractJsonArray(text, 'standings')).toEqual([{ name: 'A ] [ B', points: [[1, null], [2]] }])
  })

  it('returns null when the key is missing', () => {
    expect(extractJsonArray('{}', 'standings')).toBeNull()
  })
})

describe('F2 / F3', () => {
  const driversPage = flight(
    `6:["$","div",null,{"races":[],"standings":[` +
      `{"position":"1st","displayPosition":"1","championshipPoints":207,"driverReference":"RAFCAM01","driverTLA":"CAM","driverFirstName":"Rafael","driverLastName":"Câmara","points":[[0,18],[2,0],[null,null]]},` +
      `{"position":"2nd","displayPosition":"2","championshipPoints":200,"driverReference":"NIKTSO01","driverTLA":"TSO","driverFirstName":"Nikola","driverLastName":"Tsolov","points":[[0,25],[10,0],[null,null]]}` +
      `]}]`,
  )
  const rosterPage = flight(
    `["$","p",null,{"className":"x","children":"Invicta Racing"}],["$","span",null,{"className":"BxcytW_number","children":["$","img",null,{"src":"https://res.cloudinary.com/v1/common/f2/2026/invictaracing/rafcam01/2026.png"}]}]` +
      `["$","p",null,{"className":"x","children":"TRIDENT"}],["$","span",null,{"className":"BxcytW_number","children":["$","img",null,{"src":"https://res.cloudinary.com/v1/common/f2/2026/trident/niktso01/2026.png"}]}]`,
  )

  it('parses drivers, joining teams from the roster page', () => {
    const { drivers, round } = parseFeederDrivers(driversPage, parseFeederDriverTeams(rosterPage))
    expect(round).toBe(2)
    expect(drivers[0]).toEqual({
      position: 1,
      name: 'Rafael Câmara',
      team: 'Invicta Racing',
      nationality: '',
      points: 207,
      wins: null,
      code: 'CAM',
    })
    expect(drivers[1].team).toBe('Trident')
  })

  it('parses team standings', () => {
    const page = flight(
      `{"standings":[{"displayPosition":"1","championshipPoints":333,"teamName":"Campos Racing","points":[]}]}`,
    )
    expect(parseFeederTeams(page)).toEqual([
      { position: 1, name: 'Campos Racing', nationality: '', points: 333, wins: null },
    ])
  })
})

describe('F1 Academy', () => {
  const page = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: {
      pageProps: {
        Season: '2026 F1 Academy',
        Standings: [
          { Position: 1, TLA: 'PAL', FullName: 'Alisha  Palmowski', CountryCode: 'GB', TeamName: 'Campos Racing', TotalPoints: 172, RacePoints: [[4, 21], [null, null]] },
        ],
      },
    },
  })}</script>`

  it('parses season and drivers', () => {
    expect(parseAcademySeason(page)).toBe('2026')
    const { drivers, round } = parseAcademyDrivers(page)
    expect(round).toBe(1)
    expect(drivers[0]).toMatchObject({ position: 1, name: 'Alisha Palmowski', team: 'Campos Racing', points: 172 })
  })
})

describe('Formula E', () => {
  const page = `<title>Season 12 - 2025-26 Drivers&#x27; Standings</title><table>
    <tr><th>POS</th><th>DRIVER</th><th>TEAM</th><th>RD16 Round 16</th><th>RD17 Round 17</th><th>PTS</th></tr>
    <tr><td>1</td><th scope="row"><span><a href="/en/drivers/pascal-wehrlein">Pascal Wehrlein</a></span><span>DEU</span><span>PORSCHE FORMULA E TEAM</span></th>
      <td>PORSCHE FORMULA E TEAM</td><td>28 P1</td><td>0 P14</td><td>169</td></tr>
  </table>`

  it('parses drivers with title-cased teams', () => {
    expect(parseFeSeason(page)).toBe('2025-26')
    const { drivers, round } = parseFeDrivers(page)
    expect(round).toBe(17)
    expect(drivers).toEqual([
      { position: 1, name: 'Pascal Wehrlein', team: 'Porsche Formula E Team', nationality: 'DEU', points: 169, wins: null, code: '' },
    ])
  })

  it('parses teams', () => {
    const teams = `<table><tr><th>POS</th><th>TEAM</th><th>PTS</th></tr><tr><td>1</td><td>JAGUAR TCS RACING</td><td>288</td></tr></table>`
    expect(parseFeTeams(teams)).toEqual([
      { position: 1, name: 'Jaguar TCS Racing', nationality: '', points: 288, wins: null },
    ])
  })
})

describe('IndyCar', () => {
  const row = (rank: number, first: string, last: string, team: string, starts: number) => {
    const data = JSON.stringify({ rank, wins: rank === 1 ? 6 : 0, points: 700 - rank, firstName: first, lastName: last, countryAbbreviation: 'Spain' })
    return `<tr class="data-table-driver-row"><td>${rank}</td><td></td>
      <td><button data-driver-data='${data.replace(/"/g, '&quot;')}'><p>${first} ${last}</p></button></td>
      <td><div class="data-table-team-img-container"><img src="/t.png" alt="${team} Logo " /></div></td>
      <td></td><td>${700 - rank}</td><td>0</td><td>${starts}</td></tr>`
  }

  it('reads only the championship table', () => {
    const page = `<img src="/-/media/IndyCar/Cars/2026/x.png"><table>${row(1, 'Alex', 'Palou', 'Chip Ganassi Racing', 18)}${row(2, 'Kyle', 'Kirkwood', 'Andretti Global', 18)}</table>
      <table>${row(1, 'Rookie', 'Driver', 'Some Team', 17)}</table>`
    const { drivers, round } = parseIndyCar(page)
    expect(round).toBe(18)
    expect(drivers).toHaveLength(2)
    expect(drivers[0]).toEqual({
      position: 1,
      name: 'Alex Palou',
      team: 'Chip Ganassi Racing',
      nationality: 'Spain',
      points: 699,
      wins: 6,
      code: '',
    })
  })
})

describe('titleCaseTeam', () => {
  it('leaves mixed-case names alone and keeps acronyms', () => {
    expect(titleCaseTeam('MP Motorsport')).toBe('MP Motorsport')
    expect(titleCaseTeam('DS PENSKE')).toBe('DS Penske')
  })
})
