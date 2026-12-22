import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { emptyWorkbook } from '../data/sheets'
import { createWorkbook, normalizeWorkbookData, readWorkbook, serializeWorkbook, validateWorkbook } from './workbook'
import { validateRows } from './validation'
import type { DataRow } from '../types'

describe('Excel workbook validation and round-trip', () => {
  it('preserves all required sheets, empty-sheet headers, extra data, and extra worksheets', async () => {
    const data = emptyWorkbook()
    data.Work_Orders = []
    data.Custom_Notes = [{ Note: 'Keep this extra sheet' }]
    const workbook = createWorkbook(data)
    const roundTrip = await readWorkbook(new File([serializeWorkbook(data)], 'roundtrip.xlsx'))

    expect(validateWorkbook(workbook).valid).toBe(true)
    expect(workbook.SheetNames.filter((name) => name !== 'Custom_Notes')).toHaveLength(12)
    expect(workbook.Sheets.Work_Orders['!ref']).toBe('A1:J1')
    expect(roundTrip.Work_Orders).toHaveLength(0)
    expect(roundTrip.Custom_Notes[0].Note).toBe('Keep this extra sheet')
  })

  it('rejects missing required sheets and columns before import', () => {
    const missingSheet = createWorkbook(emptyWorkbook())
    delete missingSheet.Sheets.Equipment_Master
    expect(validateWorkbook(missingSheet).errors).toContain('Missing required sheet: Equipment_Master')

    const missingColumn = createWorkbook(emptyWorkbook())
    missingColumn.Sheets.Equipment_Master = { A1: { t: 's', v: 'Wrong heading' }, '!ref': 'A1' }
    expect(validateWorkbook(missingColumn).errors.some((error) => error.startsWith('Equipment_Master is missing columns:'))).toBe(true)
  })

  it('rejects duplicate equipment IDs and duplicate bearing codes in imported workbooks', () => {
    const data = emptyWorkbook()
    data.Equipment_Master = [{ 'Equipment ID': 'EQ-1' }, { 'Equipment ID': 'EQ-1' }]
    data.Bearing_Master = [
      { 'Bearing ID': 'BRG-1', 'Bearing Code': 'CODE-1' },
      { 'Bearing ID': 'BRG-2', 'Bearing Code': 'CODE-1' },
    ]
    const issues = validateWorkbook(createWorkbook(data)).errors.join('\n')
    expect(issues).toContain('Equipment_Master: Equipment ID values must be unique.')
    expect(issues).toContain('Bearing_Master: Each bearing code must have one unique master record.')
  })

  it('validates equipment-to-bearing foreign keys while allowing a shared master bearing', () => {
    const data = emptyWorkbook()
    data.Equipment_Master = [{ 'Equipment ID': 'EQ-1' }, { 'Equipment ID': 'EQ-2' }]
    data.Bearing_Master = [{ 'Bearing ID': 'BRG-1', 'Bearing Code': '6312 C3' }]
    const assignments = [
      { 'Mapping ID': 'MAP-1', 'Equipment ID': 'EQ-1', 'Bearing ID': 'BRG-1', 'Bearing Position': 'DE' },
      { 'Mapping ID': 'MAP-2', 'Equipment ID': 'EQ-2', 'Bearing ID': 'BRG-1', 'Bearing Position': 'DE' },
    ]

    expect(validateRows('Bearing_Mapping', assignments, data)).toBeNull()
    expect(validateRows('Bearing_Mapping', [{ ...assignments[0], 'Equipment ID': 'EQ-MISSING' }], data)).toContain('unknown Equipment ID')
    expect(validateRows('Bearing_Mapping', [{ ...assignments[0], 'Bearing ID': 'BRG-MISSING' }], data)).toContain('unknown Bearing ID')
    expect(validateRows('Bearing_Mapping', [...assignments, { ...assignments[0], 'Mapping ID': 'MAP-3' }], data)).toContain('one mapping per bearing position')
  })

  it('validates stock transactions against either bearing or spare motor stock', () => {
    const data = emptyWorkbook()
    data.Bearing_Master = [{ 'Bearing ID': 'BRG-1', 'Bearing Code': '6305' }]
    data.Spare_Motor = [{ 'Spare Motor ID': 'SP-1' }]

    expect(validateRows('Stock_Transactions', [{
      'Transaction ID': 'TX-BRG',
      'Item Type': 'Bearing',
      'Bearing ID': 'BRG-1',
      'Transaction Type': 'Stock Out',
      Quantity: 1,
    }], data)).toBeNull()
    expect(validateRows('Stock_Transactions', [{
      'Transaction ID': 'TX-SP',
      'Item Type': 'Spare Motor',
      'Spare Motor ID': 'SP-1',
      'Transaction Type': 'Stock Out',
      Quantity: 1,
    }], data)).toBeNull()
    expect(validateRows('Stock_Transactions', [{
      'Transaction ID': 'TX-BAD',
      'Item Type': 'Spare Motor',
      'Bearing ID': 'BRG-1',
      'Spare Motor ID': 'SP-1',
      'Transaction Type': 'Stock Out',
      Quantity: 1,
    }], data)).toContain('either one bearing or one spare motor')
  })

  it('treats older bearing-only stock transactions as bearing movements', () => {
    const data = emptyWorkbook()
    data.Stock_Transactions = [{
      'Transaction ID': 'TX-OLD',
      'Bearing ID': 'BRG-1',
      'Transaction Type': 'Stock Out',
      Quantity: 1,
    }]

    expect(normalizeWorkbookData(data).Stock_Transactions[0]['Item Type']).toBe('Bearing')
  })

  it('creates a blank template with all required sheet headings and no records', () => {
    const workbook = createWorkbook(emptyWorkbook())

    expect(workbook.SheetNames).toHaveLength(12)
    expect(workbook.Sheets.Bearing_Master?.['!ref']).toBe('A1:N1')
    expect(workbook.Sheets.Equipment_Master?.['!ref']).toBe('A1:T1')
  })

  it('accepts earlier company workbooks without the optional year-only columns', () => {
    const workbook = createWorkbook(emptyWorkbook())
    workbook.Sheets.Maintenance_History!['!ref'] = 'A1:J1'
    workbook.Sheets.Overhaul_Schedule!['!ref'] = 'A1:G1'

    expect(validateWorkbook(workbook).valid).toBe(true)
  })

  it('migrates the former component sheet into equipment and rewrites related IDs', async () => {
    const workbook = createWorkbook(emptyWorkbook())
    const replaceSheet = (name: string, rows: unknown[][]) => {
      workbook.Sheets[name] = XLSX.utils.aoa_to_sheet(rows)
    }
    replaceSheet('Equipment_Master', [
      ['Equipment ID', 'Equipment Tag', 'Equipment Name', 'Area', 'Process Unit', 'Equipment Configuration', 'Criticality', 'Operating Status', 'Remarks'],
      ['EQ-1', 'M-001', 'Pump motor', 'Plant A', '', 'Induction', 'A', 'In Service', ''],
    ])
    replaceSheet('Component_Master', [
      ['Component ID', 'Equipment ID', 'Component Type', 'Manufacturer', 'Model', 'Serial Number', 'Power (kW)', 'Voltage', 'Current', 'Frequency', 'RPM', 'Frame Size', 'Mounting', 'Remarks'],
      ['CMP-1', 'EQ-1', 'Motor', 'Maker', 'Model A', 'SER-1', 11, 400, 22, 50, 1470, '160M', 'B3', ''],
    ])
    replaceSheet('Bearing_Master', [
      ['Bearing ID', 'Bearing Code', 'Manufacturer', 'Bearing Type', 'Inner Diameter', 'Outer Diameter', 'Width', 'Equivalent Bearing Code', 'Supplier', 'Lead Time', 'MOQ', 'Packaging Quantity', 'Remarks'],
      ['BRG-1', '6312 C3', 'NSK', 'Deep groove', 60, 130, 31, '', '', 30, '', '', ''],
    ])
    replaceSheet('Bearing_Mapping', [
      ['Mapping ID', 'Component ID', 'Bearing ID', 'Bearing Position', 'Quantity per Position', 'Identification Status', 'Verification Status', 'Source of Information', 'Verified By', 'Verification Date', 'Remarks'],
      ['MAP-1', 'CMP-1', 'BRG-1', 'Load Side', 1, 'Identified', 'Verified', '', '', '', ''],
    ])
    replaceSheet('Identification_Log', [
      ['Identification ID', 'Component ID', 'Bearing Position', 'Proposed Bearing Code', 'Identification Status', 'Verification Status', 'Source of Information', 'Identified By', 'Identification Date', 'Verified By', 'Verification Date', 'Remarks'],
    ])
    replaceSheet('Maintenance_History', [
      ['History ID', 'Equipment ID', 'Component ID', 'Maintenance Category', 'Maintenance Type', 'Maintenance Date', 'Bearing Code', 'Quantity Replaced', 'Work Order ID', 'Remarks'],
    ])
    replaceSheet('Overhaul_Schedule', [
      ['Schedule ID', 'Component ID', 'Last Overhaul Date', 'Overhaul Interval', 'Next Overhaul Date', 'Planned Shutdown', 'Schedule Status'],
      ['OVH-1', 'CMP-1', '', 4, '2027-10-01', '', 'Planned'],
    ])
    replaceSheet('Work_Orders', [
      ['Work Order ID', 'Equipment ID', 'Component ID', 'Maintenance Category', 'Maintenance Type', 'Planned Date', 'Actual Date', 'Maintenance Status', 'Required Bearing', 'Required Quantity', 'Remarks'],
      ['WO-1', 'EQ-1', 'CMP-1', '', 'Overhaul', '2027-10-01', '', 'Planned', '', '', ''],
    ])
    replaceSheet('Spare_Compatibility', [
      ['Compatibility ID', 'Spare Motor ID', 'Component ID', 'Voltage Compatible', 'Frequency Compatible', 'RPM Compatible', 'Frame Compatible', 'Mounting Compatible', 'Shaft Compatible', 'Electrical Compatible', 'Operational Suitability', 'Approval Status', 'Approved By', 'Remarks'],
    ])
    workbook.SheetNames.push('Component_Master')
    workbook.Sheets.Component_Master = XLSX.utils.aoa_to_sheet([
      ['Component ID', 'Equipment ID', 'Component Type', 'Manufacturer', 'Model', 'Serial Number', 'Power (kW)', 'Voltage', 'Current', 'Frequency', 'RPM', 'Frame Size', 'Mounting', 'Remarks'],
      ['CMP-1', 'EQ-1', 'Motor', 'Maker', 'Model A', 'SER-1', 11, 400, 22, 50, 1470, '160M', 'B3', ''],
    ])

    expect(validateWorkbook(workbook).valid).toBe(true)
    const bytes = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })
    const migrated = await readWorkbook(new File([bytes], 'legacy.xlsx'))

    expect(migrated.Component_Master).toBeUndefined()
    expect(migrated.Equipment_Master[0]).toMatchObject({
      'Equipment Type': 'Induction Motor',
      'Location / Plant Area': 'Plant A',
      Manufacturer: 'Maker',
      'Power Rating (kW)': '11',
    })
    expect(migrated.Bearing_Mapping[0]).toMatchObject({ 'Equipment ID': 'EQ-1', 'Bearing Position': 'Load Side' })
    expect(migrated.Overhaul_Schedule[0]['Equipment ID']).toBe('EQ-1')
    expect(migrated.Work_Orders[0]['Equipment ID']).toBe('EQ-1')
  })

  it('only accepts approved spare compatibility after complete positive checks', () => {
    const assessment: DataRow = {
      'Compatibility ID': 'COMP-1',
      'Approval Status': 'Approved',
      'Voltage Compatible': 'Yes',
      'Frequency Compatible': 'Yes',
      'RPM Compatible': 'Yes',
      'Frame Compatible': 'Yes',
      'Mounting Compatible': 'Yes',
      'Shaft Compatible': 'Yes',
      'Electrical Compatible': 'Yes',
      'Operational Suitability': 'Suitable',
      'Approved By': '',
    }
    expect(validateRows('Spare_Compatibility', [assessment])).toContain('requires an approver')
    assessment['Approved By'] = 'Reliability engineer'
    expect(validateRows('Spare_Compatibility', [assessment])).toBeNull()
    assessment['Frame Compatible'] = 'No'
    expect(validateRows('Spare_Compatibility', [assessment])).toContain('electrical/mechanical')
  })
})
