import type { DataRow, WorkbookData } from '../types'
import { isAreaOfUse } from './areas'
import { overhaulClassFromMotorGrade } from './equipment'
import { calculateSafetyStock, type SafetyStockResult } from './safetyStock'

export type OverhaulClass = 'daily' | 'sdm' | 'grade-review' | 'none'
export const allClasses = 'all'

/** `none` is only for bearings, when no motor that uses them has an overhaul in the planning window. */
export const overhaulClasses: OverhaulClass[] = ['daily', 'sdm', 'grade-review', 'none']

export function className(value: OverhaulClass, indonesian = false): string {
  if (value === 'none') return indonesian ? 'Tanpa demand terjadwal' : 'No scheduled demand'
  return { daily: 'Daily', sdm: 'SDM', 'grade-review': 'Grade review' }[value]
}

const text = (value: unknown): string => String(value ?? '').trim()

/** Anything but a clear Daily or SDM, such as "SDM/Daily" or no grade, needs review. */
export function readClass(value: unknown): OverhaulClass {
  const name = text(value).toLowerCase()
  return name === 'daily' || name === 'sdm' ? name : 'grade-review'
}

/** Classes of the scheduled demand for a bearing, by the same rule as the Safety stock page. */
export function demandClasses(item: SafetyStockResult): OverhaulClass[] {
  const classes: OverhaulClass[] = []
  if (item.scheduledDailyDemand > 0) classes.push('daily')
  if (item.scheduledShutdownDemand + item.conditionalShutdownDemand > 0) classes.push('sdm')
  if (item.unclassifiedScheduledDemand > 0) classes.push('grade-review')
  return classes.length ? classes : ['none']
}

/** Finds the classes that a record of this sheet belongs to. Returns null for a sheet without classes. */
export function classFinder(data: WorkbookData, sheetName: string): ((row: DataRow) => OverhaulClass[]) | null {
  if (sheetName === 'Spare_Motor') return null
  if (sheetName === 'Overhaul_Schedule') return (row) => [readClass(row['Overhaul Class'])]

  const schedules = data.Overhaul_Schedule ?? []
  const scheduled = new Map(schedules.map((row) => [text(row['Equipment ID']), row['Overhaul Class']]))
  // The motor grade decides, and the tracker only where the grade does not say.
  const motorClass = (motor: DataRow): OverhaulClass =>
    readClass(overhaulClassFromMotorGrade(motor['Motor Grade']) || scheduled.get(text(motor['Equipment ID'])))
  if (sheetName === 'Equipment_Master') return (row) => [motorClass(row)]

  const byEquipment = new Map((data.Equipment_Master ?? []).map((row) => [text(row['Equipment ID']), motorClass(row)]))
  const byTag = new Map(schedules.map((row) => [text(row['Source Equipment Tag']), readClass(row['Overhaul Class'])]))
  const workClass = (row: DataRow): OverhaulClass => {
    const category = text(row['Maintenance Category']).toLowerCase()
    if (category.includes('shutdown') || category.includes('sdm')) return 'sdm'
    if (category.includes('daily')) return 'daily'
    return byEquipment.get(text(row['Equipment ID'])) ?? byTag.get(text(row['Source Equipment Tag'])) ?? 'grade-review'
  }
  if (!isAreaOfUse(sheetName)) return (row) => [workClass(row)]

  const demand = new Map(calculateSafetyStock(data, '95%').map((item) => [item.bearingId, demandClasses(item)]))
  // Bearings taken for a work order belong to the class of that work.
  const orders = new Map(sheetName === 'Stock_Transactions'
    ? (data.Work_Orders ?? []).map((row) => [text(row['Work Order ID']), [workClass(row)]])
    : [])
  return (row) => orders.get(text(row['Work Order ID'])) ?? demand.get(text(row['Bearing ID'])) ?? ['none']
}
