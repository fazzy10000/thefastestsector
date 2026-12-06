import { format } from 'date-fns'

/** Value for `<input type="datetime-local" step="1">`: local wall time, including seconds. */
export function toDatetimeLocalValue(timestamp: number): string {
  return format(new Date(timestamp), "yyyy-MM-dd'T'HH:mm:ss")
}

/** Parse a datetime-local value as local time. Empty or invalid input returns null. */
export function fromDatetimeLocalValue(value: string): number | null {
  if (!value.trim()) return null
  const ms = new Date(value).getTime()
  return Number.isNaN(ms) ? null : ms
}
