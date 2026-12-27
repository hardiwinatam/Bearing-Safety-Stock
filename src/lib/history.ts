import type { DataRow } from '../types'

const trackerSources = new Set(['Yearly Tracker', 'Last Execute'])

/** Tracker records that stay on the history page. Records added in the app always stay. */
const shownTrackerRows = 5

const text = (value: unknown): string => String(value ?? '').trim()
const isTrackerRow = (row: DataRow): boolean => trackerSources.has(text(row['History Source']))

/**
 * Overhauls from the imported tracker, except the latest few. The history page leaves them out, but they
 * stay in the data because the safety stock calculation counts them.
 */
export function olderTrackerRows(rows: DataRow[]): Set<DataRow> {
  return new Set(newestFirst(rows.filter(isTrackerRow)).slice(shownTrackerRows))
}

/** Newest first. A record without a date comes first too, so that a new entry is never lost at the end. */
export function newestFirst(rows: DataRow[]): DataRow[] {
  const key = (row: DataRow): string => text(row['Maintenance Date']) || text(row['Maintenance Year']) || '9999'
  return rows.map((row, index) => ({ row, index, key: key(row) }))
    .sort((left, right) => left.key === right.key ? right.index - left.index : left.key < right.key ? 1 : -1)
    .map(({ row }) => row)
}
