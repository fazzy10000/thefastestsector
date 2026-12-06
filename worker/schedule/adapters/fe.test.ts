import { describe, expect, it } from 'vitest'
import { parseFeCalendarHtml } from './fe'

describe('parseFeCalendarHtml', () => {
  it('parses the 2027 Season calendar JSON-LD with race-day endDates, double-headers, and diacritic venue matching', () => {
    const jsonLd = {
      '@type': 'ItemList',
      name: '2027 Season calendar',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          item: {
            '@type': 'SportsEvent',
            name: 'R01 Mexico City E-Prix',
            startDate: '2027-01-15',
            endDate: '2027-01-16',
            location: { name: 'Mexico City', address: { addressLocality: 'Mexico City', addressCountry: 'MX' } },
          },
        },
        {
          '@type': 'ListItem',
          position: 2,
          item: {
            '@type': 'SportsEvent',
            name: 'R02 Austin E-Prix',
            startDate: '2027-02-05',
            endDate: '2027-02-06',
            location: { name: 'Americas', address: { addressLocality: 'Austin', addressCountry: 'US' } },
          },
        },
        {
          '@type': 'ListItem',
          position: 3,
          item: {
            '@type': 'SportsEvent',
            name: 'R03 Miami E-Prix',
            startDate: '2027-02-19',
            endDate: '2027-02-20',
            location: { name: 'Miami IA', address: { addressLocality: 'Miami', addressCountry: 'US' } },
          },
        },
        {
          '@type': 'ListItem',
          position: 4,
          item: {
            '@type': 'SportsEvent',
            name: 'R04 São Paulo E-Prix',
            startDate: '2027-03-12',
            endDate: '2027-03-13',
            location: { name: 'São Paulo', address: { addressLocality: 'São Paulo', addressCountry: 'BR' } },
          },
        },
        {
          '@type': 'ListItem',
          position: 5,
          item: {
            '@type': 'SportsEvent',
            name: 'R05 Sanya E-Prix',
            startDate: '2027-04-02',
            endDate: '2027-04-03',
            location: { name: 'Sanya', address: { addressLocality: 'Sanya', addressCountry: 'CN' } },
          },
        },
        {
          '@type': 'ListItem',
          position: 6,
          item: {
            '@type': 'SportsEvent',
            name: 'R06 Jeddah E-Prix',
            startDate: '2027-04-15',
            endDate: '2027-04-16',
            location: { name: 'Jeddah', address: { addressLocality: 'Jeddah', addressCountry: 'SA' } },
          },
        },
        {
          '@type': 'ListItem',
          position: 7,
          item: {
            '@type': 'SportsEvent',
            name: 'R07 Jeddah E-Prix',
            startDate: '2027-04-16',
            endDate: '2027-04-17',
            location: { name: 'Jeddah', address: { addressLocality: 'Jeddah', addressCountry: 'SA' } },
          },
        },
        {
          '@type': 'ListItem',
          position: 8,
          item: {
            '@type': 'SportsEvent',
            name: 'R08 Monaco E-Prix',
            startDate: '2027-04-30',
            endDate: '2027-05-01',
            location: { name: 'Monte Carlo', address: { addressLocality: 'Monaco', addressCountry: 'MC' } },
          },
        },
      ],
    }

    const html = `<html><head><script type="application/ld+json">${JSON.stringify(jsonLd)}</script></head></html>`
    const events = parseFeCalendarHtml(html)

    expect(events).toHaveLength(8)
    expect(events[0]).toMatchObject({
      round: 1,
      name: 'Mexico City E-Prix',
      date: '2027-01-16',
      endDate: '2027-01-16',
    })
    expect(events[3]).toMatchObject({
      round: 4,
      name: 'São Paulo E-Prix',
      circuit: 'Anhembi Sambadrome Circuit',
      date: '2027-03-13',
    })
    expect(events[4]).toMatchObject({
      round: 5,
      name: 'Sanya E-Prix',
      date: '2027-04-03',
    })
    expect(events[5]).toMatchObject({
      round: 6,
      name: 'Jeddah E-Prix — Race 1',
      date: '2027-04-16',
    })
    expect(events[6]).toMatchObject({
      round: 7,
      name: 'Jeddah E-Prix — Race 2',
      date: '2027-04-17',
    })
  })
})
