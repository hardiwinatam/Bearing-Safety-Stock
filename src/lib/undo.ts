import type { DataRow, WorkbookData } from '../types'

/** How to turn one sheet back: single rows that changed, or a block of rows that was added or removed. */
type SheetUndo = { rows: Array<[index: number, row: DataRow]> } | { start: number; count: number; block: DataRow[] }

export interface UndoStep {
  label: string
  sheets: Record<string, SheetUndo>
  /** Whether the device already had changes of its own before this step. */
  edited: boolean
}

export const undoLimit = 20

const same = (left: DataRow, right: DataRow): boolean => left === right || JSON.stringify(left) === JSON.stringify(right)

/** Keeps only the rows that differ, so the steps stay small enough to save with the data. */
export function createUndoStep(before: WorkbookData, after: WorkbookData, label: string, edited: boolean): UndoStep {
  const sheets: Record<string, SheetUndo> = {}
  for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const old = before[name] ?? []
    const next = after[name] ?? []
    if (old === next) continue
    if (old.length === next.length) {
      const rows = old.flatMap((row, index): Array<[number, DataRow]> => same(row, next[index]) ? [] : [[index, row]])
      if (rows.length) sheets[name] = { rows }
      continue
    }
    const shortest = Math.min(old.length, next.length)
    let start = 0
    while (start < shortest && same(old[start], next[start])) start += 1
    let end = 0
    while (end < shortest - start && same(old[old.length - 1 - end], next[next.length - 1 - end])) end += 1
    sheets[name] = { start, count: next.length - end - start, block: old.slice(start, old.length - end) }
  }
  return { label, sheets, edited }
}

/** Steps must be turned back in order, the newest first. */
export function applyUndoStep(data: WorkbookData, step: UndoStep): WorkbookData {
  const result = { ...data }
  for (const [name, change] of Object.entries(step.sheets)) {
    const rows = [...(result[name] ?? [])]
    if ('rows' in change) for (const [index, row] of change.rows) rows[index] = row
    else rows.splice(change.start, change.count, ...change.block)
    result[name] = rows
  }
  return result
}
