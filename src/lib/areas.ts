import type { DataRow, WorkbookData } from '../types'
import { isInductionMotor } from './equipment'

/** Filter values that are not an area. Areas are in capitals, so they cannot be the same. */
export const allAreas = 'all'
export const noArea = 'none'

const text = (value: unknown): string => String(value ?? '').trim()

/**
 * One spelling for the same area: "pta 1", "PTA1" and "PTA-01" are PTA-1. "UTT" and "UTT-1" stay apart,
 * because the workbooks do not say that they are the same.
 */
export function areaName(value: unknown): string {
  const area = text(value).toUpperCase().replace(/\s+/g, ' ')
  const parts = area.match(/^([A-Z]+)[\s_-]*0*(\d+)$/)
  return parts ? `${parts[1]}-${parts[2]}` : area
}

const bearingSheets = ['Bearing_Master', 'Inventory', 'Stock_Transactions', 'Safety_Stock_Analysis']

/** True for pages about bearings. Those have no area of their own, only the areas of the motors that use them. */
export function isAreaOfUse(sheetName: string): boolean {
  return bearingSheets.includes(sheetName)
}

/** Areas of the induction motors that use each bearing, from the bearing positions. */
export function bearingAreas(data: WorkbookData): Map<string, string[]> {
  const equipment = new Map((data.Equipment_Master ?? []).map((row) => [text(row['Equipment ID']), row]))
  const areas = new Map<string, Set<string>>()
  for (const mapping of data.Bearing_Mapping ?? []) {
    const motor = equipment.get(text(mapping['Equipment ID']))
    const bearingId = text(mapping['Bearing ID'])
    if (!bearingId || !motor || !isInductionMotor(motor['Equipment Type'])
      || text(mapping['Identification Status']).toLowerCase() === 'unidentified'
      || text(mapping['Verification Status']).toLowerCase() === 'rejected'
      || !(Number(mapping['Quantity per Position'] ?? 0) > 0)) continue
    const area = areaName(motor['Location / Plant Area'])
    if (area) areas.set(bearingId, (areas.get(bearingId) ?? new Set()).add(area))
  }
  return new Map([...areas].map(([id, found]) => [id, [...found]]))
}

/** Finds the areas that a record of this sheet belongs to. Returns null for a sheet without areas. */
export function areaFinder(data: WorkbookData, sheetName: string): ((row: DataRow) => string[]) | null {
  if (isAreaOfUse(sheetName)) {
    const areas = bearingAreas(data)
    return (row) => areas.get(text(row['Bearing ID'])) ?? []
  }
  const list = (area: string): string[] => area ? [area] : []
  if (sheetName === 'Equipment_Master') return (row) => list(areaName(row['Location / Plant Area']))
  // Spare motors only have a shelf. Their few area cells hold remarks.
  if (sheetName === 'Spare_Motor') return null
  const byEquipment = new Map((data.Equipment_Master ?? []).map((row) => [text(row['Equipment ID']), areaName(row['Location / Plant Area'])]))
  // This page shows the tracker's own area, which can differ from the motor database.
  if (sheetName === 'Overhaul_Schedule') return (row) => list(areaName(row['Source Area']) || byEquipment.get(text(row['Equipment ID'])) || '')
  const byTag = new Map((data.Overhaul_Schedule ?? []).map((row) => [text(row['Source Equipment Tag']), areaName(row['Source Area'])]))
  return (row) => list(byEquipment.get(text(row['Equipment ID'])) || byTag.get(text(row['Source Equipment Tag'])) || '')
}

export function inArea(areas: string[], filter: string): boolean {
  return filter === allAreas || (filter === noArea ? !areas.length : areas.includes(filter))
}

export interface AreaOption { area: string; count: number }

/** Counts the records per area, with the ones without an area last. `known` areas are listed even at zero. */
export function countAreas(records: string[][], known: string[][] = records): AreaOption[] {
  const counts = new Map<string, number>()
  for (const areas of known) for (const area of areas.length ? areas : [noArea]) counts.set(area, 0)
  for (const areas of records) for (const area of areas.length ? areas : [noArea]) counts.set(area, (counts.get(area) ?? 0) + 1)
  return [...counts].map(([area, count]) => ({ area, count }))
    .sort((left, right) => Number(left.area === noArea) - Number(right.area === noArea) || left.area.localeCompare(right.area, 'en', { numeric: true }))
}
