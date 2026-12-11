const pad = (value: number) => String(value).padStart(2, '0')

/** Compact UTC time range, e.g. "08-24 09:00–09:06 UTC". */
export const formatDatasetTimeRange = (start: number, end: number): string => {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return ''
  const from = new Date(start)
  const to = new Date(end)
  const day = (date: Date) =>
    `${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
  const clock = (date: Date) =>
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`
  const sameYear = from.getUTCFullYear() === to.getUTCFullYear()
  if (sameYear && day(from) === day(to)) {
    return `${day(from)} ${clock(from)}–${clock(to)} UTC`
  }
  if (sameYear) return `${day(from)} – ${day(to)} UTC`
  return `${from.getUTCFullYear()}-${day(from)} – ${to.getUTCFullYear()}-${day(to)} UTC`
}
