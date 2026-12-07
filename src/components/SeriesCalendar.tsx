import { Fragment } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, MapPin, Sparkles } from 'lucide-react'
import { flagEmojiFromCountryCode } from '../lib/countryFlags'
import type { PillarCalendarEvent, PillarCalendarSeries } from '../lib/pillars'
import { calendarStatus, formatRaceDateRange, isRaceWeekend, sortByRaceDate } from '../lib/raceDates'

const SERIES_LABEL: Record<PillarCalendarSeries, string> = {
  f1: 'Formula 1',
  f2: 'Formula 2',
  f3: 'Formula 3',
  fe: 'Formula E',
  indycar: 'IndyCar',
  'f1-academy': 'F1 Academy',
}

export type CalendarGroup = { id: PillarCalendarSeries; label: string }

type RichEvent = PillarCalendarEvent & { date: string; endDate: string }

function isRich(event: PillarCalendarEvent): event is RichEvent {
  return Boolean(event.date && event.endDate)
}

function eventKey(event: PillarCalendarEvent): string {
  return event.id || `${event.name}-${event.date ?? event.detail}`
}

function dayLabel(dateIso: string, endIso: string): { month: string; day: string } {
  const start = new Date(`${dateIso}T12:00:00`)
  const end = new Date(`${endIso}T12:00:00`)
  const sameMonth = start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear()
  const day =
    dateIso === endIso || !sameMonth ? String(start.getDate()) : `${start.getDate()}–${end.getDate()}`
  return {
    month: start.toLocaleDateString(undefined, { month: 'short' }),
    day,
  }
}

function RaceCard({
  event,
  isNext,
  now,
}: {
  event: RichEvent
  isNext: boolean
  now: number
}) {
  const completed = calendarStatus(event.endDate, now) === 'completed'
  const thisWeekend = !completed && isRaceWeekend(event.date, event.endDate, now)
  const flag = event.countryCode ? flagEmojiFromCountryCode(event.countryCode) : ''
  const when = dayLabel(event.date, event.endDate)
  const place = event.location || ''
  const circuit = event.circuit || ''
  const showRound = typeof event.round === 'number' && event.round > 0
  const className = `group flex overflow-hidden rounded-xl border transition-colors ${
    completed
      ? 'border-gray-200 dark:border-white/10 bg-gray-50/80 dark:bg-white/[0.03]'
      : 'border-gray-200 dark:border-white/10 bg-white dark:bg-white/[0.06] shadow-sm dark:shadow-none'
  } ${isNext ? 'ring-2 ring-primary/40 dark:ring-primary/50' : 'hover:border-primary/40'}`

  const body = (
    <>
      <div
        className={`flex w-[4.5rem] shrink-0 flex-col items-center justify-center px-2 py-4 text-center ${
          completed
            ? 'bg-gray-100 text-text-secondary dark:bg-white/5 dark:text-white/40'
            : 'bg-primary/10 text-primary dark:bg-primary/20 dark:text-red-200'
        }`}
      >
        <span className="text-[10px] font-bold uppercase tracking-wider">{when.month}</span>
        <span className="text-lg font-black leading-none tabular-nums">{when.day}</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          {flag ? (
            <span className={`text-2xl leading-none ${completed ? 'grayscale' : ''}`} aria-hidden>
              {flag}
            </span>
          ) : null}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3
                className={`text-base font-bold leading-snug sm:text-lg ${
                  completed ? 'text-text-secondary dark:text-white/45' : 'text-text-primary dark:text-white'
                }`}
              >
                {event.name}
              </h3>
              {isNext && (
                <span className="inline-flex items-center gap-1 rounded-md bg-primary px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                  <Sparkles className="h-3 w-3" />
                  Next race
                </span>
              )}
              {thisWeekend && (
                <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-200">
                  This weekend
                </span>
              )}
            </div>
            {circuit ? (
              <p
                className={`mt-0.5 text-sm ${
                  completed ? 'text-text-secondary/80 dark:text-white/35' : 'text-text-secondary dark:text-white/55'
                }`}
              >
                {circuit}
              </p>
            ) : null}
            {place ? (
              <p
                className={`mt-1 flex items-center gap-1.5 text-sm ${
                  completed ? 'text-text-secondary/70 dark:text-white/30' : 'text-text-secondary dark:text-white/45'
                }`}
              >
                <MapPin className="h-4 w-4 shrink-0 opacity-70" />
                {place}
              </p>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3 dark:border-white/5 sm:flex-col sm:items-end sm:border-0 sm:pt-0">
          <span
            className={`hidden items-center gap-1.5 text-sm font-medium sm:inline-flex ${
              completed ? 'text-text-secondary dark:text-white/40' : 'text-text-primary dark:text-white'
            }`}
          >
            <CalendarDays className="h-4 w-4 opacity-70" />
            {formatRaceDateRange(event.date, event.endDate)}
          </span>
          {showRound ? (
            <span
              className={`rounded-md px-2 py-1 text-xs font-semibold tabular-nums ${
                completed
                  ? 'bg-gray-200/80 text-text-secondary dark:bg-white/10 dark:text-white/45'
                  : 'bg-primary/10 text-primary dark:bg-primary/20 dark:text-red-300'
              }`}
            >
              R{event.round}
            </span>
          ) : null}
        </div>
      </div>
    </>
  )

  if (!event.href) return <div className={className}>{body}</div>
  return (
    <Link to={event.href} className={`${className} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}>
      {body}
    </Link>
  )
}

function yearMarkers(events: RichEvent[], showYears: boolean): { event: RichEvent; year: string; showYear: boolean }[] {
  let lastYear = ''
  return events.map((event) => {
    const year = event.date.slice(0, 4)
    const showYear = showYears && year !== lastYear
    lastYear = year
    return { event, year, showYear }
  })
}

function EventList({
  events,
  nextId,
  now,
  showYears,
}: {
  events: RichEvent[]
  nextId: string | null
  now: number
  showYears: boolean
}) {
  return (
    <div className="space-y-3">
      {yearMarkers(events, showYears).map(({ event, year, showYear }) => (
        <Fragment key={eventKey(event)}>
          {showYear ? (
            <p className="pt-2 text-xs font-bold uppercase tracking-widest text-text-secondary dark:text-white/45">
              {year}
            </p>
          ) : null}
          <RaceCard event={event} isNext={eventKey(event) === nextId} now={now} />
        </Fragment>
      ))}
    </div>
  )
}

function summaryLine(events: RichEvent[], now: number): string {
  const upcoming = sortByRaceDate(events).filter((event) => calendarStatus(event.endDate, now) !== 'completed')
  const completed = events.length - upcoming.length
  const rounds = `${events.length} ${events.length === 1 ? 'round' : 'rounds'}`
  const done = `${completed} completed`
  const next = upcoming[0]
  if (!next) return `${rounds} · ${done}`
  return `${rounds} · ${done} · next: ${next.name}, ${formatRaceDateRange(next.date, next.endDate)}`
}

function GroupCalendar({
  events,
  now,
  heading,
}: {
  events: RichEvent[]
  now: number
  heading?: string
}) {
  const sorted = sortByRaceDate(events)
  const upcoming = sorted.filter((event) => calendarStatus(event.endDate, now) !== 'completed')
  const completed = sorted.filter((event) => calendarStatus(event.endDate, now) === 'completed')
  const years = new Set(sorted.map((event) => event.date.slice(0, 4)))
  const next = upcoming[0]

  return (
    <section className="mb-10">
      {heading ? (
        <h2 className="mb-3 flex items-center gap-3 text-xl font-black uppercase tracking-wide text-text-primary dark:text-white">
          <span className="inline-block h-6 w-1 rounded-full bg-primary" />
          {heading}
        </h2>
      ) : null}
      {events.length === 0 ? (
        <p className="text-sm text-text-secondary dark:text-white/50">
          No {heading ? `${heading} races` : 'races'} on the calendar yet.
        </p>
      ) : (
        <>
          <p className="mb-4 text-sm text-text-secondary dark:text-white/55">{summaryLine(sorted, now)}</p>
          {upcoming.length > 0 ? (
            <EventList events={upcoming} nextId={next ? eventKey(next) : null} now={now} showYears={years.size > 1} />
          ) : null}
          {completed.length > 0 ? (
            <div className={upcoming.length > 0 ? 'mt-8' : ''}>
              <h3 className="mb-3 text-sm font-bold uppercase tracking-widest text-text-secondary dark:text-white/45">
                Completed
              </h3>
              <EventList events={completed} nextId={null} now={now} showYears={years.size > 1} />
            </div>
          ) : null}
        </>
      )}
    </section>
  )
}

function PlainList({ events }: { events: PillarCalendarEvent[] }) {
  return (
    <ul className="mb-8 space-y-2">
      {events.map((event) => (
        <li key={eventKey(event)}>
          {event.href ? (
            <Link to={event.href} className="font-semibold text-text-primary hover:text-primary dark:text-white">
              {event.name}
            </Link>
          ) : (
            <span className="font-semibold text-text-primary dark:text-white">{event.name}</span>
          )}
          {event.detail ? <span className="text-sm text-text-secondary dark:text-white/55"> {event.detail}</span> : null}
        </li>
      ))}
    </ul>
  )
}

export default function SeriesCalendar({
  events,
  seriesLabel,
  groups,
  now = Date.now(),
}: {
  events: PillarCalendarEvent[]
  seriesLabel: string
  groups?: CalendarGroup[]
  now?: number
}) {
  if (events.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-gray-300 px-6 py-10 text-center dark:border-white/15">
        <CalendarDays className="mx-auto mb-3 h-8 w-8 text-text-secondary dark:text-white/40" />
        <p className="font-semibold text-text-primary dark:text-white">
          No {seriesLabel} races on the calendar yet.
        </p>
        <Link to="/schedule" className="mt-3 inline-block text-sm font-semibold text-primary hover:underline">
          View the full schedule
        </Link>
      </div>
    )
  }

  if (!events.every(isRich)) return <PlainList events={events} />

  if (groups && groups.length > 1) {
    return (
      <div>
        {groups.map((group) => (
          <GroupCalendar
            key={group.id}
            heading={group.label || SERIES_LABEL[group.id]}
            events={events.filter((event) => event.series === group.id)}
            now={now}
          />
        ))}
      </div>
    )
  }

  return <GroupCalendar events={events} now={now} />
}
