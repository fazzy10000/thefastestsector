import { describe, expect, it } from 'vitest'
import { parseFeederCalendarHtml } from './feeder'

describe('parseFeederCalendarHtml', () => {
  it('reads upcoming rounds from the calendar strip as well as completed ones from the results list', () => {
    const html = `
      <div>ROUND 12</div><div>Baku</div><div>24 - 26</div><div>SEP</div><span>Next</span>
      <div>ROUND 13</div><div>Lusail</div><div>27 - 29</div><div>NOV</div><span>Upcoming</span>
      <div>ROUND 14</div><div>Yas Marina</div><div>04 - 06</div><div>DEC</div>
      <div>ROUND 1</div><div>06 - 08 Mar</div><img alt="Flag of Australia"><div>Melbourne</div>
      <div>ROUND 12</div><div>24 - 26 Sep</div><img alt="Flag of Azerbaijan"><div>Baku</div>`
    const events = parseFeederCalendarHtml(html, 'f2', 2026)
    expect(events.map((e) => [e.round, e.name, e.date, e.endDate])).toEqual([
      [1, 'Formula 2 — Melbourne', '2026-03-06', '2026-03-08'],
      [12, 'Formula 2 — Baku', '2026-09-24', '2026-09-26'],
      [13, 'Formula 2 — Lusail', '2026-11-27', '2026-11-29'],
      [14, 'Formula 2 — Yas Marina', '2026-12-04', '2026-12-06'],
    ])
  })
})
