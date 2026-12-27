import * as XLSX from 'xlsx'
import { columnsBySheet, emptyWorkbook, optionalColumnsBySheet } from '../data/sheets'
import { sheetNames, type DataRow, type SheetName, type WorkbookData } from '../types'
import { normalizeBearingPosition, normalizeEquipmentType } from './equipment'
import { validateRows } from './validation'
import { parseQuantity } from './values'

const legacyColumnsBySheet: Partial<Record<SheetName, string[]>> = {
  Equipment_Master: ['Equipment ID', 'Equipment Tag', 'Equipment Name', 'Area', 'Process Unit', 'Equipment Configuration', 'Criticality', 'Operating Status', 'Remarks'],
  Bearing_Master: ['Bearing ID', 'Bearing Code', 'Manufacturer', 'Bearing Type', 'Inner Diameter', 'Outer Diameter', 'Width', 'Equivalent Bearing Code', 'Supplier', 'Lead Time', 'MOQ', 'Packaging Quantity', 'Remarks'],
  Bearing_Mapping: ['Mapping ID', 'Component ID', 'Bearing ID', 'Bearing Position', 'Quantity per Position', 'Identification Status', 'Verification Status', 'Source of Information', 'Verified By', 'Verification Date', 'Remarks'],
  Identification_Log: ['Identification ID', 'Component ID', 'Bearing Position', 'Proposed Bearing Code', 'Identification Status', 'Verification Status', 'Source of Information', 'Identified By', 'Identification Date', 'Verified By', 'Verification Date', 'Remarks'],
  Stock_Transactions: ['Transaction ID', 'Bearing ID', 'Transaction Type', 'Quantity', 'Work Order ID', 'Transaction Date', 'Storage Location', 'Authorized By', 'Remarks'],
  Maintenance_History: ['History ID', 'Equipment ID', 'Component ID', 'Maintenance Category', 'Maintenance Type', 'Maintenance Date', 'Bearing Code', 'Quantity Replaced', 'Work Order ID', 'Remarks'],
  Overhaul_Schedule: ['Schedule ID', 'Component ID', 'Last Overhaul Date', 'Overhaul Interval', 'Next Overhaul Date', 'Planned Shutdown', 'Schedule Status'],
  Work_Orders: ['Work Order ID', 'Equipment ID', 'Component ID', 'Maintenance Category', 'Maintenance Type', 'Planned Date', 'Actual Date', 'Maintenance Status', 'Required Bearing', 'Required Quantity', 'Remarks'],
  Spare_Compatibility: ['Compatibility ID', 'Spare Motor ID', 'Component ID', 'Voltage Compatible', 'Frequency Compatible', 'RPM Compatible', 'Frame Compatible', 'Mounting Compatible', 'Shaft Compatible', 'Electrical Compatible', 'Operational Suitability', 'Approval Status', 'Approved By', 'Remarks'],
}

const quantityColumnsBySheet: Partial<Record<SheetName, string[]>> = {
  Inventory: ['Quantity On Hand', 'Quantity Reserved', 'Quantity On Order', 'Minimum Stock', 'Safety Stock', 'Reorder Point', 'Maximum Stock'],
  Stock_Transactions: ['Quantity', 'Received From Order'],
  Bearing_Mapping: ['Quantity per Position'],
  Maintenance_History: ['Quantity Replaced'],
  Work_Orders: ['Required Quantity'],
  Spare_Motor: ['Quantity'],
  Safety_Stock_Analysis: ['Safety Stock'],
}

/**
 * Makes cells read by value instead of by display format: a date becomes YYYY-MM-DD whatever
 * its Excel format is, and a number keeps its digits without separators or rounding.
 */
export function readCellValues(workbook: XLSX.WorkBook): XLSX.WorkBook {
  for (const sheet of Object.values(workbook.Sheets)) {
    for (const [address, cell] of Object.entries(sheet) as Array<[string, XLSX.CellObject]>) {
      if (address.startsWith('!') || cell?.t !== 'n' || typeof cell.v !== 'number') continue
      const format = String(cell.z ?? 'General')
      if (XLSX.SSF.is_date(format)) {
        const date = cell.v >= 1 ? XLSX.SSF.parse_date_code(cell.v) : null
        if (!date) continue
        const iso = `${String(date.y).padStart(4, '0')}-${String(date.m).padStart(2, '0')}-${String(date.d).padStart(2, '0')}`
        Object.assign(cell, { t: 's', v: iso, w: iso })
      } else if (/[#0][,.][#0]/.test(format) && !format.includes('%')) {
        cell.w = String(cell.v)
      }
    }
  }
  return workbook
}

export interface WorkbookValidation {
  valid: boolean
  errors: string[]
}

export function normalizeWorkbookData(source: WorkbookData): WorkbookData {
  const data: WorkbookData = Object.fromEntries(
    Object.entries(source).map(([name, rows]) => [name, rows.map((row) => ({ ...row }))]),
  )
  const componentRows = data.Component_Master ?? []
  const equipmentRows = data.Equipment_Master ?? []
  const equipmentById = new Map(equipmentRows.map((row) => [String(row['Equipment ID'] ?? ''), row]))
  const equipmentIdByComponentId = new Map<string, string>()

  for (const component of componentRows) {
    const componentId = String(component['Component ID'] ?? '').trim()
    const equipmentId = String(component['Equipment ID'] ?? '').trim()
    if (componentId && equipmentId) equipmentIdByComponentId.set(componentId, equipmentId)
    if (!equipmentId) continue
    const equipment = equipmentById.get(equipmentId)
    if (!equipment) continue
    const values: Record<string, unknown> = {
      Manufacturer: component.Manufacturer,
      Model: component.Model,
      'Power Rating (kW)': component['Power Rating (kW)'] ?? component['Power (kW)'],
      Voltage: component.Voltage,
      Current: component.Current,
      Frequency: component.Frequency,
      RPM: component.RPM,
      'Serial Number': component['Serial Number'],
      'Frame Size': component['Frame Size'],
      Mounting: component.Mounting,
    }
    for (const [field, value] of Object.entries(values)) {
      if ((equipment[field] === '' || equipment[field] === undefined || equipment[field] === null) && value !== undefined) {
        equipment[field] = value as DataRow[string]
      }
    }
    equipment['Equipment Type'] = normalizeEquipmentType(
      equipment['Equipment Type'] || equipment['Equipment Configuration'] || component['Component Type'],
    )
    if (!equipment['Location / Plant Area'] && equipment.Area) equipment['Location / Plant Area'] = equipment.Area
  }

  for (const equipment of equipmentRows) {
    equipment['Equipment Type'] = normalizeEquipmentType(
      equipment['Equipment Type'] || equipment['Equipment Configuration'],
    )
    delete equipment['Equipment Configuration']
    if (!equipment['Location / Plant Area'] && equipment.Area) equipment['Location / Plant Area'] = equipment.Area
    delete equipment.Area
  }

  const migrateRelation = (sheetName: string) => {
    data[sheetName] = (data[sheetName] ?? []).map((row) => {
      const oldComponentId = String(row['Component ID'] ?? '').trim()
      const resolvedEquipmentId = String(row['Equipment ID'] ?? '').trim()
        || equipmentIdByComponentId.get(oldComponentId)
        || ''
      const migrated: DataRow = { ...row, 'Equipment ID': resolvedEquipmentId }
      delete migrated['Component ID']
      if ('Bearing Position' in migrated) {
        migrated['Bearing Position'] = normalizeBearingPosition(migrated['Bearing Position'])
      }
      return migrated
    })
  }

  for (const relationSheet of [
    'Bearing_Mapping',
    'Identification_Log',
    'Maintenance_History',
    'Overhaul_Schedule',
    'Work_Orders',
    'Spare_Compatibility',
  ]) migrateRelation(relationSheet)

  data.Stock_Transactions = (data.Stock_Transactions ?? []).map((row) => ({
    ...row,
    'Item Type': String(row['Item Type'] ?? '').trim()
      || (String(row['Spare Motor ID'] ?? '').trim() ? 'Spare Motor' : 'Bearing'),
  }))

  data.Bearing_Master = (data.Bearing_Master ?? []).map((row): DataRow => ({
    ...row,
    'Bore (mm)': row['Bore (mm)'] ?? row['Inner Diameter'] ?? '',
    'Outer Diameter (mm)': row['Outer Diameter (mm)'] ?? row['Outer Diameter'] ?? '',
    'Width (mm)': row['Width (mm)'] ?? row.Width ?? '',
  })).map((row) => {
    delete row['Inner Diameter']
    delete row['Outer Diameter']
    delete row.Width
    return row
  })
  for (const [sheetName, columns] of Object.entries(quantityColumnsBySheet)) {
    for (const row of data[sheetName] ?? []) {
      for (const column of columns) {
        const value = row[column]
        if (typeof value === 'string' && value.includes(',')) row[column] = parseQuantity(value) ?? value
      }
    }
  }
  delete data.Component_Master
  return data
}

export function validateWorkbook(workbook: XLSX.WorkBook): WorkbookValidation {
  const errors: string[] = []
  const legacyModel = Boolean(workbook.Sheets.Component_Master)
    || Boolean(workbook.Sheets.Bearing_Mapping
      && XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets.Bearing_Mapping, { header: 1, defval: '' })[0]
        ?.map((header) => String(header).trim()).includes('Component ID'))
  const rawData: WorkbookData = {}
  if (legacyModel && !workbook.Sheets.Component_Master) {
    errors.push('Legacy workbook is missing required sheet: Component_Master')
  }
  for (const sheetName of sheetNames) {
    const sheet = workbook.Sheets[sheetName]
    if (!sheet) {
      errors.push(`Missing required sheet: ${sheetName}`)
      continue
    }
    const headers = (XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' })[0] ?? [])
      .map((header) => String(header).trim())
    const optionalColumns = legacyModel
      ? new Set<string>()
      : new Set(optionalColumnsBySheet[sheetName] ?? [])
    const expectedColumns = legacyModel
      ? legacyColumnsBySheet[sheetName] ?? columnsBySheet[sheetName]
      : columnsBySheet[sheetName]
    const missingColumns = expectedColumns.filter((column) => !optionalColumns.has(column) && !headers.includes(column))
    if (legacyModel && ['Bearing_Mapping', 'Identification_Log', 'Maintenance_History', 'Overhaul_Schedule', 'Work_Orders', 'Spare_Compatibility'].includes(sheetName)) {
      const hasEquipmentLink = headers.includes('Equipment ID')
      const hasComponentLink = headers.includes('Component ID')
      if (!hasEquipmentLink && !hasComponentLink) missingColumns.push('Equipment ID or Component ID')
    }
    if (missingColumns.length) {
      errors.push(`${sheetName} is missing columns: ${missingColumns.join(', ')}`)
      continue
    }
    rawData[sheetName] = XLSX.utils.sheet_to_json<DataRow>(sheet, { defval: '', raw: false })
  }

  for (const sheetName of workbook.SheetNames) {
    if (sheetNames.includes(sheetName as SheetName)) continue
    const sheet = workbook.Sheets[sheetName]
    if (sheet) rawData[sheetName] = XLSX.utils.sheet_to_json<DataRow>(sheet, { defval: '', raw: false })
  }

  if (legacyModel) {
    const equipmentIds = new Set((rawData.Equipment_Master ?? []).map((row) => String(row['Equipment ID'] ?? '').trim()))
    const orphanComponent = (rawData.Component_Master ?? []).find((row) => {
      const equipmentId = String(row['Equipment ID'] ?? '').trim()
      return !equipmentId || !equipmentIds.has(equipmentId)
    })
    if (orphanComponent) {
      errors.push(`Component_Master contains a record that cannot be merged: Equipment ID ${String(orphanComponent['Equipment ID'] ?? '(blank)')} is missing from Equipment_Master.`)
    }
  }

  const normalized = normalizeWorkbookData(rawData)
  for (const sheetName of sheetNames) {
    if (!workbook.Sheets[sheetName]) continue
    const rowIssue = validateRows(sheetName, normalized[sheetName] ?? [], normalized)
    if (rowIssue) {
      errors.push(`${sheetName}: ${rowIssue}`)
    }
  }
  return { valid: errors.length === 0, errors }
}

export async function readWorkbook(file: File): Promise<WorkbookData> {
  const workbook = readCellValues(XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false, cellNF: true }))
  const validation = validateWorkbook(workbook)
  if (!validation.valid) {
    throw new Error(validation.errors.join('\n'))
  }
  const data: WorkbookData = {}
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName]
    if (!sheet) continue
    data[sheetName] = XLSX.utils.sheet_to_json<DataRow>(sheet, { defval: '', raw: false })
  }
  if (Object.values(data).every((rows) => rows.length === 0)) {
    throw new Error('This workbook has headings but no records, so it was not imported. Your current data is unchanged.')
  }
  return normalizeWorkbookData(data)
}

export function createWorkbook(data: WorkbookData, names: readonly SheetName[] = sheetNames): XLSX.WorkBook {
  const workbook = XLSX.utils.book_new()
  for (const sheetName of names) {
    const rows = data[sheetName] ?? []
    const extraHeaders = Array.from(new Set(rows.flatMap((item) => Object.keys(item))))
      .filter((header) => !columnsBySheet[sheetName].includes(header))
    const headers = [...columnsBySheet[sheetName], ...extraHeaders]
    const worksheet = XLSX.utils.aoa_to_sheet([
      headers,
      ...rows.map((row) => headers.map((header) => row[header] ?? '')),
    ])
    worksheet['!cols'] = headers.map((header) => ({ wch: Math.min(Math.max(header.length + 3, 14), 30) }))
    const lastColumn = XLSX.utils.encode_col(headers.length - 1)
    worksheet['!autofilter'] = { ref: `A1:${lastColumn}${Math.max(rows.length + 1, 1)}` }
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName)
  }
  for (const [sheetName, rows] of Object.entries(data)) {
    if (sheetName === 'Component_Master') continue
    if (sheetNames.includes(sheetName as SheetName)) continue
    const worksheet = XLSX.utils.json_to_sheet(rows)
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31))
  }
  return workbook
}

export function serializeWorkbook(data: WorkbookData): ArrayBuffer {
  return XLSX.write(createWorkbook(data), { bookType: 'xlsx', type: 'array', compression: true })
}

export function downloadWorkbook(data: WorkbookData, filename = 'MCCI_Bearing_Database.xlsx'): void {
  XLSX.writeFile(createWorkbook(data), filename, { compression: true })
}

/** Exports one table. The file has only that sheet, so it cannot be imported over a full workspace by mistake. */
export function downloadSheet(sheetName: SheetName, rows: DataRow[]): void {
  XLSX.writeFile(createWorkbook({ [sheetName]: rows }, [sheetName]), `${sheetName}.xlsx`, { compression: true })
}

export function downloadTemplate(): void {
  downloadWorkbook(emptyWorkbook(), 'MCCI_Bearing_Database_Template.xlsx')
}

