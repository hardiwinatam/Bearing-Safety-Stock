import { bearingName, spareName } from './items'
import { parseBearingList } from './bearingList'
import { localDateValue } from './values'
import type { DataRow, WorkbookData } from '../types'

/** One line of the clock history. */
export interface LogEntry {
  /** Exact moment, as an ISO time. */
  time: string
  text: string
  /** Account ID or initials in use on this device, when known. */
  by: string
}

/** The log stays on the device when it is locked, like the changes themselves. */
export const logStorageKey = 'mcci-bearing-management-log-v1'
const logLimit = 1000

export function readLog(): LogEntry[] {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(logStorageKey) ?? '[]')
    return Array.isArray(saved) ? saved as LogEntry[] : []
  } catch {
    return []
  }
}

/** Adds to what is stored now, because another tab may have written in the meantime. Returns the whole log. */
export function appendLog(entry: LogEntry): LogEntry[] {
  const log = [...readLog(), entry].slice(-logLimit)
  try {
    window.localStorage.setItem(logStorageKey, JSON.stringify(log))
  } catch {
    // A full storage already shows a warning when the data itself is saved.
  }
  return log
}

/** Date and time on this device, such as "2026-12-27 15:45". */
export function localTimeValue(date = new Date()): string {
  return `${localDateValue(date)} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

export const recordedAt = 'Recorded At'
export const recordedBy = 'Recorded By'
const stampedSheets: Record<string, { idColumn: string; columns: string[] }> = {
  Stock_Transactions: { idColumn: 'Transaction ID', columns: [recordedAt, recordedBy] },
  Maintenance_History: { idColumn: 'History ID', columns: [recordedAt, recordedBy] },
  Work_Orders: { idColumn: 'Work Order ID', columns: [recordedBy] },
}

/** Puts the time and the account on records that were just added. Records from before this feature stay without them. */
export function stampNewRecords(before: WorkbookData, updates: Partial<WorkbookData>, account: string, now = new Date()): Partial<WorkbookData> {
  const result = { ...updates }
  const stamps: Record<string, string> = { [recordedAt]: localTimeValue(now), [recordedBy]: account }
  for (const [sheetName, { idColumn, columns }] of Object.entries(stampedSheets)) {
    const rows = updates[sheetName]
    if (!rows || rows === before[sheetName]) continue
    const earlier = new Map((before[sheetName] ?? []).map((row) => [row[idColumn], row]))
    result[sheetName] = rows.map((row) => {
      const known = earlier.get(row[idColumn])
      // A work order can get another number. It is not a new record then.
      const renamed = !known && sheetName === 'Work_Orders' && rows.length <= earlier.size
      if (renamed) return row
      const added = columns
        .filter((column) => !row[column])
        .map((column) => [column, known ? known[column] : stamps[column]])
        .filter(([, value]) => value)
      return added.length ? { ...row, ...Object.fromEntries(added) } : row
    })
  }
  return result
}

const text = (value: unknown): string => String(value ?? '').trim()

function nameOf(data: WorkbookData, column: string, id: string): string {
  const find = (sheet: string): DataRow | undefined => (data[sheet] ?? []).find((row) => text(row[column]) === id)
  if (column === 'Bearing ID') return bearingName(find('Bearing_Master')) || id
  if (column === 'Spare Motor ID') return spareName(find('Spare_Motor')) || id
  if (column === 'Equipment ID') return text(find('Equipment_Master')?.['Equipment Tag']) || id
  return id
}

/** Names a record the way people know it, such as "Stock In 5 × 6308 ZZC3 (TXN-261227-DW59)". */
export function describeRecord(data: WorkbookData, sheetName: string, row: DataRow, id: string): string {
  const linked = (column: string): string => text(row[column]) && nameOf(data, column, text(row[column]))
  let name = ''
  if (sheetName === 'Stock_Transactions') name = `${text(row['Transaction Type'])} ${text(row.Quantity)} × ${linked('Bearing ID') || linked('Spare Motor ID')}`
  else if (sheetName === 'Equipment_Master') name = text(row['Equipment Tag'])
  else if (sheetName === 'Bearing_Master') name = bearingName(row)
  else if (sheetName === 'Spare_Motor') name = spareName(row)
  else name = linked('Bearing ID') || linked('Spare Motor ID') || linked('Equipment ID')
  return name && name !== id ? `${name} (${id})` : id
}

/** Lists the fields that an edit changed, such as "Quantity On Hand 5 → 7". */
export function describeEdit(data: WorkbookData, before: DataRow, after: DataRow): string {
  const show = (column: string, value: unknown): string => {
    if (column !== 'Bearing List') return nameOf(data, column, text(value)) || 'empty'
    const items = parseBearingList(value).items
    if (!items) return 'motor list'
    return items.map((item) => `${item.quantity} × ${nameOf(data, 'Bearing ID', item.bearingId)}`).join(', ') || 'no bearings'
  }
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((column) => text(before[column]) !== text(after[column]) && !['Before Completion', recordedAt, recordedBy].includes(column))
  const shown = changed.slice(0, 3).map((column) => `${column} ${show(column, before[column])} → ${show(column, after[column])}`)
  return [...shown, changed.length > 3 ? `${changed.length - 3} more` : ''].filter(Boolean).join('; ')
}
