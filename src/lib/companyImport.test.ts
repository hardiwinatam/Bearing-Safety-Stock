import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { readCompanySources } from './companyImport'

function createSourceFile(name: string, sheetName: string, rows: unknown[][]): File {
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), sheetName)
  const bytes = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })
  return new File([bytes], name)
}

function stockSource(): File {
  const header: unknown[] = Array.from({ length: 37 }, () => '')
  Object.entries({
    0: 'Code', 1: 'Item Name', 2: 'Unit', 3: 'Group',
    5: 'Loc-1', 6: 'QTY1', 7: 'Loc-2', 8: 'QTY2',
    18: 'Safety\nStock', 19: 'Stok Awal', 20: 'Barang Masuk',
    21: 'Barang Keluar', 22: 'Stok Akhir',
    24: 'Tgl', 25: 'Kode Barang', 26: 'Nama Barang', 27: 'Jumlah', 28: 'Satuan', 29: 'Keterangan',
    31: 'Tgl', 32: 'Kode Barang', 33: 'Nama Barang', 34: 'Jumlah', 35: 'Satuan', 36: 'Keterangan',
  }).forEach(([index, value]) => { header[Number(index)] = value })
  const row: unknown[] = Array.from({ length: 37 }, () => '')
  Object.entries({
    0: 'BRG1', 1: '6001 ZZC3 NSK', 5: 'A-01', 6: 3, 18: 1, 22: 3,
    24: '21-Dec-26', 25: 'BRG1', 26: '6001 ZZC3 NSK', 27: 2,
    31: '20-Dec-26', 32: 'BRG1', 33: '6001 ZZC3 NSK', 34: 1, 36: 'WO-1',
  }).forEach(([index, value]) => { row[Number(index)] = value })
  const secondBearing: unknown[] = Array.from({ length: 37 }, () => '')
  Object.entries({ 0: 'BRG2', 1: '6202 ZZCM NSK', 6: 2, 22: 2 }).forEach(([index, value]) => { secondBearing[Number(index)] = value })
  const thirdBearing: unknown[] = Array.from({ length: 37 }, () => '')
  Object.entries({ 0: 'BRG3', 1: '6202 ZZC3 NSK', 6: 1, 22: 1 }).forEach(([index, value]) => { thirdBearing[Number(index)] = value })
  const title: unknown[] = Array.from({ length: 37 }, () => '')
  title[24] = 'BARANG MASUK'
  title[31] = 'BARANG KELUAR'
  return createSourceFile('stock.xlsm', 'Laporan Stok', [
    title,
    ['Tgl', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', 'Tgl'],
    [], [], [], header, row, secondBearing, thirdBearing,
  ])
}

function motorSource(): File {
  const header: unknown[] = Array.from({ length: 40 }, () => '')
  Object.entries({
    1: 'Area', 2: 'Type Motor', 4: 'Tag Number', 6: 'Capacity (KW) & Pole',
    7: 'VOLT', 8: 'BEARING (COUPLING)', 9: 'BEARING                    (FAN)',
    10: 'MANUFACTURE', 11: 'Rpm', 12: 'TYPE', 13: 'FRAME', 14: 'AMP. (A)',
    15: 'Serial No', 26: 'Motor Grade', 32: 'Operation',
  }).forEach(([index, value]) => { header[Number(index)] = value })
  const row: unknown[] = Array.from({ length: 40 }, () => '')
  Object.entries({
    1: 'Plant A', 2: 'Induction Motor', 4: 'M-001', 6: '11 kW / 4 pole',
    7: '400 V', 8: '6001 ZZC3', 9: '6202', 10: 'Maker', 11: 1470,
    12: 'Model X', 13: '160M', 14: '22 A', 15: 'SERIAL-1', 26: 'A',
  }).forEach(([index, value]) => { row[Number(index)] = value })
  const secondRow: unknown[] = Array.from({ length: 40 }, () => '')
  Object.entries({
    1: 'Plant A', 2: 'Induction Motor', 4: 'M-002', 9: 'No at name plate', 26: 'C',
  }).forEach(([index, value]) => { secondRow[Number(index)] = value })
  return createSourceFile('motors.xlsx', 'ALL MOTOR rev EDMS sept 2020', [[], [], header, row, secondRow])
}

function spareMotorSource(): File {
  const header: unknown[] = Array.from({ length: 21 }, () => '')
  Object.entries({
    0: 'NO', 1: 'LOKASI', 2: 'TYPE MOTOR', 3: 'AREA', 4: 'TAG NO',
    5: 'QTY', 6: 'STATUS', 9: 'kW/Pole', 10: 'VOLT', 11: 'BEARING (COUPLING)',
    12: 'BEARING (FAN)', 13: 'MANUFACTURE', 14: 'RPM', 15: 'TYPE',
    16: 'FRAME', 17: 'AMP. (A)', 18: 'Serial No', 20: 'REMARK',
  }).forEach(([index, value]) => { header[Number(index)] = value })
  const row: unknown[] = Array.from({ length: 21 }, () => '')
  Object.entries({
    0: 'SP-1', 1: 'Motor Store', 2: 'Induction', 3: 'Plant A', 4: 'SPARE-01',
    5: 2, 6: 'NITIP', 9: '11 kW / 4 pole', 10: '400 V',
    11: '6001 ZZC3', 12: '6202', 13: 'Maker', 14: 1470,
    15: 'Model X', 16: '160M', 17: '22 A', 18: 'SERIAL-2', 20: 'Source note',
  }).forEach(([index, value]) => { row[Number(index)] = value })
  return createSourceFile('spares.xlsx', 'MOTOR SPARE 2021.rev1', [[], header, row])
}

function overhaulSource(): File {
  const header: unknown[] = Array.from({ length: 55 }, () => '')
  Object.entries({
    1: 'Area', 3: 'Power Source', 4: 'Type', 5: 'TAG NO.',
    6: 'Tag Mech', 10: 'KW', 11: 'Pole', 12: 'Voltage',
    13: 'Bearing Load', 14: 'Bearing Fan', 46: 'Last Execute',
    47: 'Next Execute', 48: 'Cycle', 49: 'Remarks', 50: 'Daily/SDM',
    51: 'Maintenance Strategy', 52: 'SDM 2024', 53: 'Daily 2024', 54: 'Daily 2023',
  }).forEach(([index, value]) => { header[Number(index)] = value })
  const row: unknown[] = Array.from({ length: 55 }, () => '')
  Object.entries({
    1: 'Plant A', 3: 'Electric', 4: 'Induction Motor', 5: 'M 001',
    10: 11, 12: '400 V', 13: '6001 ZZC3', 14: '6202',
    46: '2024', 47: '2028', 48: '4', 49: 'Source note',
    50: 'Daily', 51: 'PM', 52: 'v',
  }).forEach(([index, value]) => { row[Number(index)] = value })
  const dailyRow: unknown[] = Array.from({ length: 55 }, () => '')
  Object.entries({
    1: 'Plant A', 3: 'Electric', 4: 'Induction Motor', 5: 'M-002',
    46: '2023', 47: '2027', 48: '4', 50: 'Daily', 51: 'CBM', 54: 'v',
  }).forEach(([index, value]) => { dailyRow[Number(index)] = value })
  const unmatchedRow: unknown[] = Array.from({ length: 55 }, () => '')
  Object.entries({
    1: 'Plant B', 3: 'Electric', 4: 'Induction Motor', 5: 'M-999',
    46: '2025', 47: '2029', 48: '4', 49: 'Unmatched source record',
    50: 'Daily', 51: 'PM',
  }).forEach(([index, value]) => { unmatchedRow[Number(index)] = value })
  return createSourceFile('overhaul.xlsx', 'Overhaul Motor (rev.final)', [
    [], [], [], [], [], [], [], [], [], [], [], header, row, dailyRow, unmatchedRow,
  ])
}

describe('MCCI source workbook import', () => {
  it('maps stock, motors, year-based overhaul history, and stock movements without inventing detail', async () => {
    const result = await readCompanySources([stockSource(), motorSource(), overhaulSource(), spareMotorSource()])

    expect(result.data.Equipment_Master).toHaveLength(2)
    expect(result.data.Equipment_Master[0]['Equipment Tag']).toBe('M-001')
    expect(result.data.Equipment_Master[0]['Equipment Type']).toBe('Induction Motor')
    expect(result.data.Equipment_Master[0]['Motor Grade']).toBe('A')
    expect(result.data.Equipment_Master[0]['Power Rating (kW)']).toBe(11)
    expect(result.data.Equipment_Master[0]['Location / Plant Area']).toBe('Plant A')
    expect(result.data.Equipment_Master[0].Manufacturer).toBe('Maker')
    expect(result.data.Component_Master).toBeUndefined()
    expect(result.data.Inventory[0]['Quantity On Hand']).toBe(3)
    expect(result.data.Inventory[0]['Safety Stock']).toBe(1)
    expect(result.data.Safety_Stock_Analysis[0]['Safety Stock']).toBe(1)
    expect(result.data.Stock_Transactions.map((row) => row['Transaction Type'])).toEqual(['Stock In', 'Stock Out'])
    expect(result.data.Stock_Transactions.every((row) => row['Item Type'] === 'Bearing')).toBe(true)
    expect(result.data.Stock_Transactions[0]['Transaction Date']).toBe('2026-12-21')

    const loadMapping = result.data.Bearing_Mapping.find((row) => row['Bearing Position'] === 'Load Side')
    const fanMapping = result.data.Bearing_Mapping.find((row) => row['Bearing Position'] === 'Fan Side')
    expect(loadMapping?.['Bearing ID']).toBe('BRG1')
    expect(loadMapping?.['Equipment ID']).toBe('EQ-0001')
    expect(loadMapping?.['Verification Status']).toBe('Pending')
    expect(fanMapping?.['Bearing ID']).toMatch(/^OBS-BRG-/)
    const unidentifiedMapping = result.data.Bearing_Mapping.find((row) => row.Remarks === 'Source bearing label: No at name plate')
    expect(unidentifiedMapping?.['Identification Status']).toBe('Unidentified')
    expect(unidentifiedMapping?.['Bearing ID']).toBe('')
    expect(result.data.Identification_Log).toHaveLength(1)
    expect(result.data.Overhaul_Schedule[0]['Last Overhaul Year']).toBe('2024')
    expect(result.data.Overhaul_Schedule[0]['Equipment ID']).toBe('EQ-0001')
    expect(result.data.Overhaul_Schedule[0]['Next Overhaul Year']).toBe('2028')
    expect(result.data.Overhaul_Schedule[0]['Source Cycle']).toBe('4')
    expect(result.data.Overhaul_Schedule[0]['Overhaul Class']).toBe('SDM')
    expect(result.data.Overhaul_Schedule[0]['Source Overhaul Class']).toBe('Daily')
    expect(result.data.Overhaul_Schedule[0]['Maintenance Strategy']).toBe('PM')
    expect(result.data.Overhaul_Schedule[0]['Tracked History Years']).toBe('2023, 2024')
    const unmatchedSchedule = result.data.Overhaul_Schedule.find((row) => row['Source Equipment Tag'] === 'M-999')
    expect(unmatchedSchedule?.['Equipment ID']).toBe('')
    expect(unmatchedSchedule?.['Source Area']).toBe('Plant B')
    expect(unmatchedSchedule?.['Source Remarks']).toBe('Unmatched source record')
    expect(result.data.Maintenance_History[0]['Maintenance Year']).toBe('2024')
    expect(result.data.Maintenance_History[0]['Maintenance Date']).toBe('')
    expect(result.data.Maintenance_History[0]['Maintenance Category']).toBe('Shutdown Maintenance (SDM)')
    expect(result.data.Maintenance_History[0]['History Source']).toBe('Yearly Tracker')
    expect(result.data.Maintenance_History[0]['Equipment ID']).toBe('EQ-0001')
    expect(result.data.Maintenance_History.find((row) => row['Source Equipment Tag'] === 'M-002')?.['Maintenance Category']).toBe('Daily Planned Maintenance')
    expect(result.data.Maintenance_History.find((row) => row['Source Equipment Tag'] === 'M-999')?.['Maintenance Year']).toBe('2025')
    expect(result.data.Maintenance_History.find((row) => row['Source Equipment Tag'] === 'M-999')?.['History Source']).toBe('Last Execute')
    expect(result.data.Overhaul_Schedule.find((row) => row['Source Equipment Tag'] === 'M-999')?.['Overhaul Class']).toBe('Grade review')
    expect(result.warnings.some((warning) => warning.includes('Motor Grade was used'))).toBe(true)
    expect(result.data.Spare_Motor).toHaveLength(1)
    expect(result.data.Spare_Motor[0].Quantity).toBe(2)
    expect(result.data.Spare_Motor[0]['Source Status']).toBe('NITIP')
    expect(result.data.Spare_Motor[0]['Availability Status']).toBe('')
    expect(result.warnings.some((warning) => warning.includes('ambiguous'))).toBe(true)
  })

  it('requires all three source workbooks', async () => {
    await expect(readCompanySources([stockSource()])).rejects.toThrow('Select the bearing-stock, motor-database, and long-term-overhaul workbooks together.')
  })
})
