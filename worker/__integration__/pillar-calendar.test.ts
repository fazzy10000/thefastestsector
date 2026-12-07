import { SELF, env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { PillarCalendarEventSchema, parseContract } from '../../src/lib/contracts'

describe('Worker + D1 integration: series calendar payload', () => {
  it('returns structured calendar events for every series group and keeps the old link fields', async () => {
    const now = Date.now()
    const events = [
      {
        id: 'f3-late',
        name: 'Formula 3 Melbourne Round',
        circuit: 'Albert Park',
        location: 'Melbourne',
        country: 'Australia',
        countryCode: 'AUS',
        date: '2027-03-13',
        endDate: '2027-03-14',
        series: 'f3',
        round: 1,
      },
      {
        id: 'f2-early',
        name: 'Formula 2 Melbourne Round',
        circuit: 'Albert Park',
        location: 'Melbourne',
        country: 'Australia',
        countryCode: 'AUS',
        date: '2027-03-12',
        endDate: '2027-03-14',
        series: 'f2',
        round: 1,
      },
      {
        id: 'indycar-500',
        name: 'Indianapolis 500',
        circuit: 'Indianapolis Motor Speedway',
        location: 'Speedway',
        country: 'United States',
        countryCode: 'USA',
        date: '2027-05-30',
        endDate: '2027-05-30',
        series: 'indycar',
        round: 6,
      },
    ]
    await env.DB.prepare(
      `INSERT INTO schedule_snapshot (id, events_json, sources_json, synced_at)
       VALUES ('live', ?, '{}', ?)`,
    )
      .bind(JSON.stringify(events), now)
      .run()

    const feederRes = await SELF.fetch('https://thefastestsector.com/api/pillar?path=/feeder-series/calendar')
    expect(feederRes.status).toBe(200)
    const feeder = (await feederRes.json()) as { kind: string; events: unknown[] }
    expect(feeder.kind).toBe('calendar')
    const feederEvents = feeder.events.map((event, index) =>
      parseContract(PillarCalendarEventSchema, event, `feeder event ${index}`),
    )
    expect(feederEvents.map((event) => event.series)).toEqual(['f2', 'f3'])
    expect(feederEvents[0]).toMatchObject({
      name: 'Formula 2 Melbourne Round',
      detail: 'Albert Park · 2027-03-12',
      href: '/feeder-series/races/2027-formula-2-melbourne-round',
      circuit: 'Albert Park',
      location: 'Melbourne',
      countryCode: 'AUS',
      date: '2027-03-12',
      endDate: '2027-03-14',
      round: 1,
    })

    const indyRes = await SELF.fetch('https://thefastestsector.com/api/pillar?path=/indycar/calendar')
    expect(indyRes.status).toBe(200)
    const indy = (await indyRes.json()) as { events: unknown[] }
    const indyEvents = indy.events.map((event) => parseContract(PillarCalendarEventSchema, event, 'indycar event'))
    expect(indyEvents).toHaveLength(1)
    expect(indyEvents[0]?.href).toBe('/indycar/races/2027-indianapolis-500')

    const page = await SELF.fetch('https://thefastestsector.com/indycar/calendar')
    expect(page.status).toBe(200)
    const html = await page.text()
    expect(html).toContain('Indianapolis 500')
    expect(html).toContain('/indycar/races/2027-indianapolis-500')
  })
})
