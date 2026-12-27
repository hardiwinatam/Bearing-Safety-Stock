import type { DataRow } from '../types'

/** Imported records that stay on the page. Records added in the app always stay. */
const shownImportedRows = 5

const text = (value: unknown): string => String(value ?? '').trim()

interface RecentPage {
  /** What the page calls its older records, and why they are kept. */
  olderLabel: string
  keptFor: string
  isImported: (row: DataRow) => boolean
  dateOf: (row: DataRow) => string
}

/** Pages that show the newest record first and leave out older imported ones. */
export const recentPages: Record<string, RecentPage> = {
  Maintenance_History: {
    olderLabel: 'older overhauls',
    keptFor: 'the stock calculation',
    isImported: (row) => ['Yearly Tracker', 'Last Execute'].includes(text(row['History Source'])),
    dateOf: (row) => text(row['Maintenance Date']) || text(row['Maintenance Year']),
  },
  Stock_Transactions: {
    olderLabel: 'older transactions',
    keptFor: 'the stock records',
    // The company import numbers its rows; the app uses a date or a work order in the ID.
    isImported: (row) => /^TXN-\d{4}$/.test(text(row['Transaction ID'])),
    dateOf: (row) => text(row['Transaction Date']),
  },
}

/** Newest first. A record without a date comes first too, so that a new entry is never lost at the end. */
export function newestFirst(sheetName: string, rows: DataRow[]): DataRow[] {
  const page = recentPages[sheetName]
  if (!page) return rows
  return rows.map((row, index) => ({ row, index, key: `${page.dateOf(row) || '9999'} ${text(row['Recorded At'])}` }))
    .sort((left, right) => left.key === right.key ? right.index - left.index : left.key < right.key ? 1 : -1)
    .map(({ row }) => row)
}

/** Imported records that the page leaves out. They stay in the data, because other pages count them. */
export function olderImportedRows(sheetName: string, rows: DataRow[]): Set<DataRow> {
  const page = recentPages[sheetName]
  return new Set(page ? newestFirst(sheetName, rows.filter(page.isImported)).slice(shownImportedRows) : [])
}
