import type { DataRow } from '../types'

export interface BearingListItem {
  bearingId: string
  quantity: number
}

/** Stored when someone removed every bearing, so the motor's own list is not used again. */
export const noBearings = 'None'

/**
 * Reads the bearing list of a work order, such as "BRG60 x2; BRG28 x1".
 * Returns null when it is blank, which means that the order follows the motor's own bearings.
 */
export function parseBearingList(value: unknown): { items: BearingListItem[] | null; error: string | null } {
  const source = String(value ?? '').trim()
  if (!source) return { items: null, error: null }
  if (source.toLowerCase() === noBearings.toLowerCase()) return { items: [], error: null }
  const quantities = new Map<string, number>()
  for (const part of source.split(';').map((item) => item.trim()).filter(Boolean)) {
    const match = part.match(/^(.+?)\s+x\s*(\d+)$/i)
    const quantity = Number(match?.[2])
    if (!match || quantity <= 0) return { items: [], error: `The bearing list has an entry that cannot be read: ${part}. Write it as "BRG60 x2".` }
    quantities.set(match[1], (quantities.get(match[1]) ?? 0) + quantity)
  }
  return { items: [...quantities].map(([bearingId, quantity]) => ({ bearingId, quantity })), error: null }
}

export function formatBearingList(items: BearingListItem[]): string {
  return items.length ? items.map(({ bearingId, quantity }) => `${bearingId} x${quantity}`).join('; ') : noBearings
}

export function isOverhaul(row: DataRow): boolean {
  return String(row['Maintenance Type'] ?? '').toLowerCase().includes('overhaul')
}
