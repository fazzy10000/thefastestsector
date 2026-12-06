import { describe, expect, it } from 'vitest'
import { fromDatetimeLocalValue, toDatetimeLocalValue } from '../../lib/datetimeLocal'

describe('datetime-local values', () => {
  it('round-trips a timestamp through local wall time', () => {
    const timestamp = Date.UTC(2026, 5, 15, 18, 30, 45)
    const value = toDatetimeLocalValue(timestamp)
    expect(value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/)
    expect(fromDatetimeLocalValue(value)).toBe(timestamp)
  })

  it('does not use the UTC clock time from toISOString', () => {
    const timestamp = Date.UTC(2026, 0, 2, 3, 4, 5)
    const utcSlice = new Date(timestamp).toISOString().slice(0, 19)
    const local = toDatetimeLocalValue(timestamp)
    if (new Date().getTimezoneOffset() !== 0) {
      expect(local).not.toBe(utcSlice)
    }
    expect(fromDatetimeLocalValue(local)).toBe(timestamp)
    expect(fromDatetimeLocalValue(utcSlice)).toBe(new Date(utcSlice).getTime())
  })

  it('returns null for blank or invalid input', () => {
    expect(fromDatetimeLocalValue('')).toBeNull()
    expect(fromDatetimeLocalValue('   ')).toBeNull()
    expect(fromDatetimeLocalValue('not-a-date')).toBeNull()
  })
})
