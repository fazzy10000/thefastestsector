/** Local calendar day helpers shared by the series calendar cards. */

export function formatRaceDateRange(dateIso: string, endIso: string): string {
  const start = new Date(`${dateIso}T12:00:00`)
  const end = new Date(`${endIso}T12:00:00`)
  const sameMonth =
    start.getFullYear() === end.getFullYear() && start.getMonth() === end.getMonth()
  const sameDay = dateIso === endIso

  const monthDay = (d: Date, withYear: boolean) =>
    d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      ...(withYear ? { year: 'numeric' } : {}),
    })

  if (sameDay) return monthDay(start, true)
  if (sameMonth) {
    return `${start.toLocaleDateString(undefined, { month: 'short' })} ${start.getDate()}-${end.getDate()}, ${end.getFullYear()}`
  }
  return `${monthDay(start, false)} – ${monthDay(end, true)}`
}

export function calendarStatus(
  endDate: string,
  now: number = Date.now(),
): 'upcoming' | 'completed' {
  const end = new Date(`${endDate}T23:59:59.999`).getTime()
  const startOfDay = new Date(now)
  startOfDay.setHours(0, 0, 0, 0)
  return end < startOfDay.getTime() ? 'completed' : 'upcoming'
}

/** True while the reader's local clock is inside the race weekend. */
export function isRaceWeekend(date: string, endDate: string, now: number = Date.now()): boolean {
  const start = new Date(`${date}T00:00:00`).getTime()
  const end = new Date(`${endDate}T23:59:59.999`).getTime()
  return now >= start && now <= end
}

export function sortByRaceDate<T extends { date?: string; round?: number; id?: string; name: string }>(
  events: T[],
): T[] {
  return [...events].sort((a, b) => {
    const byDate = (a.date ?? '').localeCompare(b.date ?? '')
    if (byDate !== 0) return byDate
    const byRound = (a.round ?? 0) - (b.round ?? 0)
    if (byRound !== 0) return byRound
    return (a.id ?? a.name).localeCompare(b.id ?? b.name)
  })
}
