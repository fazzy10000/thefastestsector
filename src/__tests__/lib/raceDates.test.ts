import { describe, expect, it } from 'vitest'
import { calendarStatus, formatRaceDateRange, isRaceWeekend } from '../../lib/raceDates'

describe('race date helpers', () => {
  it('formats a single day, a same-month range, and a range across months', () => {
    expect(formatRaceDateRange('2026-05-30', '2026-05-30')).toMatch(/30/)
    expect(formatRaceDateRange('2026-05-30', '2026-05-30')).toMatch(/2026/)
    expect(formatRaceDateRange('2026-05-22', '2026-05-24')).toMatch(/22-24/)
    expect(formatRaceDateRange('2026-05-22', '2026-05-24')).toMatch(/2026/)
    const across = formatRaceDateRange('2026-05-30', '2026-06-02')
    expect(across).toMatch(/30/)
    expect(across).toMatch(/2/)
    expect(across).toMatch(/2026/)
  })

  it('treats a weekend that has ended as completed and one still ahead as upcoming', () => {
    const now = new Date(2026, 11, 6, 12).getTime()
    expect(calendarStatus('2026-05-24', now)).toBe('completed')
    expect(calendarStatus('2026-12-06', now)).toBe('upcoming')
    expect(calendarStatus('2027-03-14', now)).toBe('upcoming')
  })

  it('marks today as inside the race weekend', () => {
    const now = new Date(2026, 11, 6, 12).getTime()
    expect(isRaceWeekend('2026-12-05', '2026-12-06', now)).toBe(true)
    expect(isRaceWeekend('2026-05-22', '2026-05-24', now)).toBe(false)
  })
})
