import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import SeriesCalendar from '../../components/SeriesCalendar'
import type { PillarCalendarEvent } from '../../lib/pillars'

const NOW = new Date(2026, 11, 6, 12).getTime()

function event(overrides: Partial<PillarCalendarEvent> & Pick<PillarCalendarEvent, 'name'>): PillarCalendarEvent {
  return {
    detail: 'Circuit · date',
    href: '/indycar/races/test',
    date: '2027-03-14',
    endDate: '2027-03-14',
    circuit: 'Test Circuit',
    location: 'Test City',
    countryCode: 'USA',
    round: 1,
    series: 'indycar',
    ...overrides,
  }
}

function renderCalendar(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>)
}

describe('SeriesCalendar', () => {
  it('puts upcoming races before completed ones and marks the next race', () => {
    renderCalendar(
      <SeriesCalendar
        seriesLabel="Formula 1"
        now={NOW}
        events={[
          event({
            id: 'done',
            name: 'Monaco Grand Prix',
            date: '2026-05-22',
            endDate: '2026-05-24',
            series: 'f1',
          }),
          event({
            id: 'next',
            name: 'Australian Grand Prix',
            date: '2027-03-12',
            endDate: '2027-03-14',
            series: 'f1',
          }),
        ]}
      />,
    )

    const links = screen.getAllByRole('link')
    expect(links[0]).toHaveTextContent('Australian Grand Prix')
    expect(links[0]).toHaveTextContent('Next race')
    expect(links[1]).toHaveTextContent('Monaco Grand Prix')
    expect(screen.getByRole('heading', { name: 'Completed' })).toBeInTheDocument()
    expect(screen.getByText('2027')).toBeInTheDocument()
    expect(screen.getByText('2026')).toBeInTheDocument()
  })

  it('labels a race happening now as this weekend', () => {
    renderCalendar(
      <SeriesCalendar
        seriesLabel="IndyCar"
        now={NOW}
        events={[
          event({
            id: 'live',
            name: 'Firestone Grand Prix',
            date: '2026-12-05',
            endDate: '2026-12-06',
          }),
        ]}
      />,
    )
    expect(screen.getByText('This weekend')).toBeInTheDocument()
    expect(screen.getByText('Next race')).toBeInTheDocument()
  })

  it('splits feeder races into Formula 2 and Formula 3', () => {
    renderCalendar(
      <SeriesCalendar
        seriesLabel="Feeder Series"
        now={NOW}
        groups={[
          { id: 'f2', label: 'Formula 2' },
          { id: 'f3', label: 'Formula 3' },
        ]}
        events={[
          event({ id: 'f2', name: 'Formula 2 Melbourne Round', series: 'f2' }),
          event({ id: 'f3', name: 'Formula 3 Melbourne Round', series: 'f3' }),
        ]}
      />,
    )
    expect(screen.getByRole('heading', { name: 'Formula 2' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Formula 3' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Formula 2 Melbourne Round/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Formula 3 Melbourne Round/ })).toBeInTheDocument()
  })

  it('shows an empty state when a series has no races', () => {
    renderCalendar(<SeriesCalendar seriesLabel="Formula E" events={[]} now={NOW} />)
    expect(screen.getByText('No Formula E races on the calendar yet.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View the full schedule' })).toHaveAttribute('href', '/schedule')
  })

  it('falls back to the plain list when dates are missing', () => {
    renderCalendar(
      <SeriesCalendar
        seriesLabel="IndyCar"
        now={NOW}
        events={[{ name: 'Long Beach', detail: 'Streets of Long Beach · 2026-04-19', href: '/indycar/races/long-beach' }]}
      />,
    )
    expect(screen.queryByText('Next race')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Long Beach' })).toBeInTheDocument()
    expect(screen.getByText(/Streets of Long Beach/)).toBeInTheDocument()
  })

  it('hides a missing flag and a zero round', () => {
    renderCalendar(
      <SeriesCalendar
        seriesLabel="IndyCar"
        now={NOW}
        events={[
          event({
            name: 'Mystery Grand Prix',
            countryCode: '',
            round: 0,
          }),
        ]}
      />,
    )
    expect(screen.queryByText('R0')).not.toBeInTheDocument()
    expect(screen.queryByText('🏁')).not.toBeInTheDocument()
  })
})
