import type { DataRow, WorkbookData } from '../types'
import { isInductionMotor } from './equipment'
import { newRecordId } from './recordId'
import { localDateValue, parseQuantity } from './values'

/** Something that people pick by name in a form. The ID is stored, but not shown. */
export interface PickItem {
  id: string
  name: string
  detail: string
  /** Bearings only: stock that is not reserved. */
  free?: number
}

export interface NewItem {
  name: string
  quantity: number
  location: string
}

export interface NewItemResult {
  id: string
  updates: Partial<WorkbookData> | null
  error: string
}

const text = (value: unknown): string => String(value ?? '').trim()
const compact = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, '')
/** Labels copied from the motor data that are not linked to a stock item. */
const isMotorLabel = (bearingId: string): boolean => bearingId.startsWith('OBS-')

export function bearingName(row: DataRow | undefined): string {
  return text(row?.['Bearing Code']) || text(row?.['Bearing ID'])
}

export function spareName(row: DataRow | undefined): string {
  return text(row?.['Motor Tag']) || [text(row?.Manufacturer), text(row?.Model)].filter(Boolean).join(' ') || text(row?.['Spare Motor ID'])
}

/**
 * `stocked` lists only bearings with a stock record, `catalog` also those without one, and `all` adds the
 * labels from the motor data.
 */
export function bearingItems(data: WorkbookData, scope: 'stocked' | 'catalog' | 'all'): PickItem[] {
  const inventory = new Map((data.Inventory ?? []).map((row) => [text(row['Bearing ID']), row]))
  return (data.Bearing_Master ?? []).flatMap((row) => {
    const id = text(row['Bearing ID'])
    const stock = inventory.get(id)
    if (!id || (scope !== 'all' && isMotorLabel(id)) || (scope === 'stocked' && !stock)) return []
    const free = (parseQuantity(stock?.['Quantity On Hand']) ?? 0) - (parseQuantity(stock?.['Quantity Reserved']) ?? 0)
    return [{ id, name: bearingName(row), free, detail: stock ? `${free} free in stock` : isMotorLabel(id) ? 'Label from the motor data' : 'No stock record' }]
  }).sort(byName)
}

export function spareItems(data: WorkbookData): PickItem[] {
  return (data.Spare_Motor ?? []).filter((row) => text(row['Spare Motor ID'])).map((row) => ({
    id: text(row['Spare Motor ID']),
    name: spareName(row),
    // Several spares share a tag or have none, so this has to tell them apart.
    detail: [
      text(row['Motor Tag']) && [text(row.Manufacturer), text(row.Model)].filter(Boolean).join(' '),
      text(row.Power) && `${text(row.Power)} kW`,
      text(row.RPM) && `${text(row.RPM)} RPM`,
      text(row['Storage Location']),
      `${parseQuantity(row.Quantity) ?? 0} in stock`,
    ].filter(Boolean).join(' · '),
  })).sort(byName)
}

export function equipmentItems(data: WorkbookData, inductionOnly: boolean): PickItem[] {
  return (data.Equipment_Master ?? [])
    .filter((row) => text(row['Equipment ID']) && (!inductionOnly || isInductionMotor(row['Equipment Type'])))
    .map((row) => ({
      id: text(row['Equipment ID']),
      name: text(row['Equipment Tag']) || text(row['Equipment Name']) || text(row['Equipment ID']),
      detail: [
        text(row['Equipment Tag']) && text(row['Equipment Name']),
        text(row['Location / Plant Area']),
        text(row['Power Rating (kW)']) && `${text(row['Power Rating (kW)'])} kW`,
        text(row['Equipment ID']),
      ].filter(Boolean).join(' · '),
    })).sort(byName)
}

function byName(left: PickItem, right: PickItem): number {
  return left.name.localeCompare(right.name, undefined, { numeric: true })
}

/**
 * Finds items that contain every typed word, whatever the spaces and dashes: "6308zz c3" finds
 * "6308 ZZC3 NSK". Names that start with the typed text come first.
 */
export function searchItems(items: PickItem[], query: string): PickItem[] {
  const words = query.split(/\s+/).map(compact).filter(Boolean)
  if (!words.length) return items
  const whole = compact(query)
  const ranked = items.flatMap((item) => {
    const name = compact(item.name)
    const all = `${name} ${compact(item.detail)}`
    if (!all.includes(whole) && !words.every((word) => all.includes(word))) return []
    return [{ item, rank: name.startsWith(whole) ? 0 : name.includes(whole) ? 1 : words.every((word) => name.includes(word)) ? 2 : 3 }]
  })
  return ranked.sort((left, right) => left.rank - right.rank).map(({ item }) => item)
}

function checkNew({ name, quantity }: NewItem): string {
  if (!name.trim()) return 'Enter a name.'
  return Number.isInteger(quantity) && quantity >= 0 ? '' : 'The quantity must be a whole number, 0 or more.'
}

/** Adds a bearing to the catalog and, unless `withStock` is false, its stock record. */
export function addBearing(data: WorkbookData, item: NewItem, withStock = true): NewItemResult {
  const failed = (error: string): NewItemResult => ({ id: '', updates: null, error })
  const issue = checkNew(item)
  if (issue) return failed(issue)
  const master = data.Bearing_Master ?? []
  const existing = master.find((row) => compact(text(row['Bearing Code'])) === compact(item.name))
  if (existing) {
    return failed(isMotorLabel(text(existing['Bearing ID']))
      ? `"${text(existing['Bearing Code'])}" is only a label in the motor data. Use a fuller name for the stock item, such as "${text(existing['Bearing Code'])} NSK".`
      : `"${text(existing['Bearing Code'])}" already exists. Search for that name.`)
  }
  const id = newRecordId('Bearing_Master', new Set(master.map((row) => text(row['Bearing ID']))))
  const inventory = data.Inventory ?? []
  return {
    id,
    error: '',
    updates: {
      Bearing_Master: [...master, { 'Bearing ID': id, 'Bearing Code': item.name.trim() }],
      ...(withStock ? {
        Inventory: [...inventory, {
          'Inventory ID': newRecordId('Inventory', new Set(inventory.map((row) => text(row['Inventory ID'])))),
          'Bearing ID': id,
          'Quantity On Hand': item.quantity,
          'Quantity Reserved': 0,
          'Quantity On Order': 0,
          'Storage Location': item.location.trim(),
          'Last Updated': localDateValue(),
        }],
      } : {}),
    },
  }
}

export function addSpareMotor(data: WorkbookData, item: NewItem): NewItemResult {
  const issue = checkNew(item)
  if (issue) return { id: '', updates: null, error: issue }
  const spares = data.Spare_Motor ?? []
  const id = newRecordId('Spare_Motor', new Set(spares.map((row) => text(row['Spare Motor ID']))))
  return {
    id,
    error: '',
    updates: {
      Spare_Motor: [...spares, {
        'Spare Motor ID': id,
        'Motor Tag': item.name.trim(),
        'Storage Location': item.location.trim(),
        'Availability Status': item.quantity > 0 ? 'Available' : 'Unavailable',
        Quantity: item.quantity,
      }],
    },
  }
}
