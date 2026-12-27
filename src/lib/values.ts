import type { DataRow } from '../types'

/** Reads a stock quantity, including text such as "1,200". Returns null when it is blank or not a number. */
export function parseQuantity(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const source = String(value ?? '').trim()
  if (!source) return null
  const plain = /^[-+]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(source) ? source.replaceAll(',', '') : source
  const parsed = Number(plain)
  return Number.isFinite(parsed) ? parsed : null
}

/** Today in the user's own time zone. toISOString() would give yesterday before 07:00 in UTC+7. */
export function localDateValue(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/** True when two records hold the same values. A missing column and an empty one count as the same. */
export function sameRow(left: DataRow | undefined, right: DataRow | undefined): boolean {
  if (left === right) return true
  if (!left || !right) return false
  const keys = new Set([...Object.keys(left), ...Object.keys(right)])
  return [...keys].every((key) => (left[key] ?? '') === (right[key] ?? ''))
}
