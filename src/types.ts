export type CellValue = string | number | boolean | null
export type DataRow = Record<string, CellValue>
export type WorkbookData = Record<string, DataRow[]>

export const sheetNames = [
  'Equipment_Master',
  'Bearing_Master',
  'Bearing_Mapping',
  'Identification_Log',
  'Inventory',
  'Stock_Transactions',
  'Maintenance_History',
  'Overhaul_Schedule',
  'Work_Orders',
  'Spare_Motor',
  'Spare_Compatibility',
  'Safety_Stock_Analysis',
] as const

export type SheetName = (typeof sheetNames)[number]

export interface SheetDefinition {
  name: SheetName
  path: string
  label: string
  description: string
  icon: string
  columns: string[]
  section: 'master' | 'operations' | 'warehouse' | 'analysis'
}

