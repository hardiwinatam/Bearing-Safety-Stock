import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { emptyWorkbook } from '../data/sheets'
import type { DataRow, WorkbookData } from '../types'
import { readCompanySources } from './companyImport'
import { reconcileStockTransaction } from './inventory'
import { calculateSafetyStock, type SafetyStockResult } from './safetyStock'
import { validateRows, validateWorkOrderRename } from './validation'
import { localDateValue, parseQuantity } from './values'
import { completeWorkOrder } from './workOrders'
import { createWorkbook, normalizeWorkbookData, readWorkbook, validateWorkbook } from './workbook'

const now = new Date(2026, 11, 27)

function workspace(overrides: Partial<WorkbookData> = {}): WorkbookData {
  return {
    ...emptyWorkbook(),
    Equipment_Master: [{ 'Equipment ID': 'E1', 'Equipment Tag': 'M1', 'Equipment Type': 'Induction Motor', 'Motor Grade': 'B' }],
    Bearing_Master: [{ 'Bearing ID': 'B1', 'Bearing Code': '6312' }],
    Bearing_Mapping: [{ 'Mapping ID': 'M1', 'Equipment ID': 'E1', 'Bearing ID': 'B1', 'Bearing Position': 'Load Side', 'Quantity per Position': 2 }],
    Inventory: [{ 'Inventory ID': 'I1', 'Bearing ID': 'B1', 'Quantity On Hand': 0, 'Safety Stock': 1 }],
    ...overrides,
  } as WorkbookData
}
const calculate = (data: WorkbookData, date = now): SafetyStockResult => calculateSafetyStock(data, '95%', date)[0]
const schedule = (values: DataRow): DataRow[] => [{ 'Schedule ID': 'S1', 'Equipment ID': 'E1', 'Overhaul Class': 'Daily', ...values }]
const order = (values: DataRow = {}): DataRow => ({
  'Work Order ID': 'W1', 'Equipment ID': 'E1', 'Maintenance Type': 'Overhaul', 'Maintenance Status': 'Planned', 'Planned Date': '2026-12-28', ...values,
})
const completion = { actualDate: '2026-12-27', maintenanceCategory: 'Daily Planned Maintenance', remarks: '', spareMotorId: '', spareMotorQuantity: 0 }
const stock = (values: DataRow = {}): DataRow[] => [{ 'Inventory ID': 'I1', 'Bearing ID': 'B1', 'Quantity On Hand': 0, 'Quantity Reserved': 0, 'Quantity On Order': 0, ...values }]
const gradeA: DataRow[] = [{ 'Equipment ID': 'E1', 'Equipment Type': 'Induction Motor', 'Motor Grade': '1A' }]

describe('overhaul demand', () => {
  it('keeps an overdue overhaul in the target across the new year until it is done', () => {
    const data = workspace({ Overhaul_Schedule: schedule({ 'Next Overhaul Year': '2026' }) })
    expect(calculate(data)).toMatchObject({ scheduledDailyDemand: 2, overdueDemand: 0 })
    expect(calculate(data, new Date(2027, 0, 1))).toMatchObject({ scheduledDailyDemand: 2, overdueDemand: 2, netProcurement: 3 })
    data.Overhaul_Schedule[0]['Last Overhaul Year'] = '2026'
    expect(calculate(data, new Date(2027, 0, 1)).scheduledDailyDemand).toBe(0)
  })

  it('lists overhauls planned before last year for checking instead of buying for them', () => {
    const result = calculate(workspace({ Overhaul_Schedule: schedule({ 'Next Overhaul Year': '2014' }) }))
    expect(result).toMatchObject({ scheduledDailyDemand: 0, overdueReviewDemand: 2, stockingTarget: 1 })
  })

  it('never drops SDM demand: it is confirmed or waiting for a shutdown', () => {
    const sdm = (values: DataRow) => calculate(workspace({ Equipment_Master: gradeA, Overhaul_Schedule: schedule({ 'Overhaul Class': 'SDM', ...values }) }))
    expect(sdm({ 'Next Overhaul Year': '2025', 'Planned Shutdown': '2027' })).toMatchObject({ scheduledShutdownDemand: 2, overdueDemand: 2 })
    expect(sdm({ 'Next Overhaul Year': '2027', 'Planned Shutdown': '2026-12-30' }).scheduledShutdownDemand).toBe(2)
    expect(sdm({ 'Next Overhaul Year': '2027' }).conditionalShutdownDemand).toBe(2)
  })

  it('counts only overhaul work orders in the window, and applies the SDM rule to them', () => {
    expect(calculate(workspace({ Work_Orders: [order({ 'Maintenance Type': 'Inspection' })] })).plannedDemand).toBe(0)
    expect(calculate(workspace({ Work_Orders: [order({ 'Planned Date': '2031-01-01' })] })).plannedDemand).toBe(0)
    expect(calculate(workspace({ Work_Orders: [order()] })).plannedDemand).toBe(2)
    expect(calculate(workspace({ Equipment_Master: gradeA, Work_Orders: [order()] }))).toMatchObject({ plannedDemand: 0, conditionalShutdownDemand: 2 })
  })

  it('counts a work order and its schedule once, even in different months', () => {
    const data = workspace({ Work_Orders: [order()], Overhaul_Schedule: schedule({ 'Next Overhaul Date': '2027-01-05' }) })
    expect(calculate(data).plannedDemand).toBe(2)
  })

  it('counts bearings reserved for a work order once', () => {
    const data = workspace({
      Work_Orders: [order()],
      Inventory: stock({ 'Quantity On Hand': 3, 'Quantity Reserved': 2, 'Safety Stock': 1 }),
      Stock_Transactions: [{ 'Transaction ID': 'T1', 'Bearing ID': 'B1', 'Transaction Type': 'Reservation', Quantity: 2, 'Work Order ID': 'W1' }],
    })
    expect(calculate(data)).toMatchObject({ inventoryPosition: 1, stockingTarget: 1, netProcurement: 0 })
  })

  it('uses the motor grade even when the stored schedule class is out of date', () => {
    const data = workspace({ Overhaul_Schedule: schedule({ 'Overhaul Class': 'Grade review', 'Next Overhaul Year': '2027' }) })
    expect(calculate(data)).toMatchObject({ scheduledDailyDemand: 2, unclassifiedScheduledDemand: 0 })
  })

  it('counts overhauls completed in the app in the annual model without counting tracker marks twice', () => {
    const history = (source: string, year: string, id: string): DataRow => ({ 'History ID': id, 'Equipment ID': 'E1', 'Maintenance Type': 'Overhaul', 'Maintenance Year': year, 'History Source': source })
    const data = workspace({
      Overhaul_Schedule: schedule({ 'Tracked History Years': '2024, 2025, 2026', 'Next Overhaul Year': '2030' }),
      Maintenance_History: [history('Yearly Tracker', '2024', 'h1'), history('Work Order', '2026', 'h2')],
    })
    expect(calculate(data).averageAnnualDemand).toBeCloseTo(4 / 3)
    data.Maintenance_History.push(history('Yearly Tracker', '2026', 'h3'))
    expect(calculate(data).averageAnnualDemand).toBeCloseTo(4 / 3)
  })

  it('asks for a review when the stock quantity is unknown', () => {
    expect(calculate(workspace({ Inventory: stock({ 'Quantity On Hand': '', 'Safety Stock': 1 }) }))).toMatchObject({ inventoryKnown: false, netProcurement: null })
  })

  it('reads slash dates day first', () => {
    const due = (date: string) => calculate(workspace({ Overhaul_Schedule: schedule({ 'Next Overhaul Date': date }) })).scheduledDailyDemand
    expect(due('25/10/2027')).toBe(2)
    expect(due('01/12/2028')).toBe(0)
  })
})

describe('stock movements', () => {
  it('takes received stock off the open order, and puts it back when the receipt is deleted', () => {
    const receipt = reconcileStockTransaction(stock({ 'Quantity On Order': 5 }), null, { 'Bearing ID': 'B1', 'Transaction Type': 'Stock In', Quantity: 7 })
    expect(receipt.inventory[0]).toMatchObject({ 'Quantity On Hand': 7, 'Quantity On Order': 0 })
    const undone = reconcileStockTransaction(receipt.inventory, receipt.transaction, null)
    expect(undone.inventory[0]).toMatchObject({ 'Quantity On Hand': 0, 'Quantity On Order': 5 })
  })

  it('is not blocked by a problem on another bearing', () => {
    const rows = [...stock({ 'Quantity On Hand': 10 }), { 'Bearing ID': 'BAD', 'Quantity On Hand': -1 }]
    expect(reconcileStockTransaction(rows, null, { 'Bearing ID': 'B1', 'Transaction Type': 'Stock Out', Quantity: 1 }).error).toBeNull()
  })

  it('uses the stock reserved for a work order when it is completed', () => {
    const reserved = { 'Transaction ID': 'T1', 'Bearing ID': 'B1', 'Transaction Type': 'Reservation', Quantity: 2, 'Work Order ID': 'W1' }
    const data = workspace({ Work_Orders: [order()], Inventory: stock({ 'Quantity On Hand': 2, 'Quantity Reserved': 2 }), Stock_Transactions: [reserved] })
    const result = completeWorkOrder(data, order(), completion)
    expect(result.error).toBeNull()
    expect(result.updates?.Inventory?.[0]).toMatchObject({ 'Quantity On Hand': 0, 'Quantity Reserved': 0 })
    const forOthers = completeWorkOrder({ ...data, Stock_Transactions: [] }, order(), completion)
    expect(forOthers.error).toContain('reserved for other work')
  })

  it('closes the schedule when the order is done in another month', () => {
    const data = workspace({ Work_Orders: [order()], Inventory: stock({ 'Quantity On Hand': 4 }), Overhaul_Schedule: schedule({ 'Next Overhaul Date': '2027-01-05' }) })
    expect(completeWorkOrder(data, order(), completion).updates?.Overhaul_Schedule?.[0]['Schedule Status']).toBe('Completed')
  })

  it('allows one inventory record per bearing', () => {
    const rows = [...stock(), ...stock({ 'Inventory ID': 'I2' })]
    expect(validateRows('Inventory', rows, workspace())).toContain('already has an inventory record')
  })
})

describe('workbooks', () => {
  const file = (workbook: XLSX.WorkBook): File => new File([XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })], 'book.xlsx')

  it('accepts work orders and its own export when a stock-out row carries a note', () => {
    const data = workspace({
      Work_Orders: [order()],
      Stock_Transactions: [{ 'Transaction ID': 'T1', 'Item Type': 'Bearing', 'Bearing ID': 'B1', 'Transaction Type': 'Stock Out', Quantity: 1, 'Work Order ID': 'ganti bearing' }],
    })
    expect(validateRows('Work_Orders', data.Work_Orders, data)).toBeNull()
    expect(validateWorkbook(createWorkbook(data)).errors).toEqual([])
    expect(validateWorkOrderRename('ganti bearing', 'W2', data)).toContain('Cannot change')
    expect(validateWorkOrderRename('W1', 'W2', data)).toBeNull()
  })

  it('refuses a workbook without records', async () => {
    await expect(readWorkbook(file(createWorkbook(emptyWorkbook())))).rejects.toThrow('no records')
  })

  it('exports one table as one sheet, which cannot be imported as a full workspace', () => {
    const workbook = createWorkbook({ Equipment_Master: workspace().Equipment_Master }, ['Equipment_Master'])
    expect(workbook.SheetNames).toEqual(['Equipment_Master'])
    expect(validateWorkbook(workbook).valid).toBe(false)
  })

  it.each(['m/d/yy', 'dd/mm/yyyy', 'm/d/yyyy', 'd-mmm-yy'])('reads a date shown as %s by its value', async (format) => {
    const workbook = createWorkbook(workspace({ Overhaul_Schedule: schedule({ 'Next Overhaul Date': 46335 }) }))
    const sheet = workbook.Sheets.Overhaul_Schedule
    const cell = Object.values(sheet).find((item) => (item as XLSX.CellObject)?.v === 46335) as XLSX.CellObject
    cell.z = format
    expect((await readWorkbook(file(workbook))).Overhaul_Schedule[0]['Next Overhaul Date']).toBe('2026-11-09')
  })

  it('reads quantities typed as text and leaves a blank grade blank', () => {
    const data = normalizeWorkbookData(workspace({
      Inventory: stock({ 'Quantity On Hand': '1,200' }),
      Equipment_Master: [{ 'Equipment ID': 'E1', 'Motor Grade': '', Criticality: 'A' }],
    }))
    expect(data.Inventory[0]['Quantity On Hand']).toBe(1200)
    expect(data.Equipment_Master[0]['Motor Grade']).toBe('')
  })

  it.each([
    ['22222E', '22222EK/C3 SKF', false],
    ['6312ZZ', '6312ZZC3 NSK', false],
    ['6312 ZZ', '6312 ZZ C3 NSK', false],
    ['6312 ZZ', '6312 ZZ NSK', true],
    ['6312ZZC3', '6312 ZZ C3 NSK', true],
  ])('links motor bearing %s to stock item %s: %s', async (motor, stockName, linked) => {
    const book = (name: string, rows: unknown[][]): File => {
      const workbook = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Data')
      return new File([XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })], name)
    }
    const { data } = await readCompanySources([
      book('stock.xlsx', [['Code', 'Item Name', 'Stok Akhir'], ['BRG1', stockName, 3]]),
      book('motors.xlsx', [['Tag Number', 'Manufacture', 'Bearing (Coupling)', 'Bearing (Fan)', 'Type Motor'], ['M-1', 'X', motor, '', 'Induction']]),
      book('overhaul.xlsx', [['Tag No.', 'Last Execute', 'Next Execute', 'Cycle', 'Daily/SDM'], ['M-1', '2023', '2027', '4', 'Daily']]),
    ])
    expect(data.Bearing_Mapping[0]['Bearing ID'] === 'BRG1').toBe(linked)
  })

  it('leaves out motors in area PET without renumbering the others', async () => {
    const book = (name: string, rows: unknown[][]): File => {
      const workbook = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Data')
      return new File([XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })], name)
    }
    const { data, warnings } = await readCompanySources([
      book('stock.xlsx', [['Code', 'Item Name', 'Stok Akhir'], ['BRG1', '6312 ZZ NSK', 3]]),
      book('motors.xlsx', [
        ['Tag Number', 'Area', 'Manufacture', 'Bearing (Coupling)', 'Bearing (Fan)', 'Type Motor'],
        ['A-1', 'PET', 'X', '6312 ZZ', '', 'Induction'],
        ['B-1', 'UTT', 'X', '6312 ZZ', '', 'Induction'],
      ]),
      book('overhaul.xlsx', [['Tag No.', 'Last Execute', 'Next Execute', 'Cycle', 'Daily/SDM'], ['B-1', '2023', '2027', '4', 'Daily']]),
    ])
    expect(data.Equipment_Master.map((row) => [row['Equipment ID'], row['Equipment Tag']])).toEqual([['EQ-0002', 'B-1']])
    expect(data.Bearing_Mapping).toHaveLength(1)
    expect(data.Inventory).toHaveLength(1)
    expect(warnings).toContain('1 motors in area PET were left out.')
  })

  it('counts the year columns as finished overhauls, not the yearly plan, and closes demolished motors', async () => {
    const book = (name: string, rows: unknown[][]): File => {
      const workbook = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Data')
      return new File([XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })], name)
    }
    const thisYear = new Date().getFullYear()
    const { data } = await readCompanySources([
      book('stock.xlsx', [['Code', 'Item Name', 'Stok Akhir'], ['BRG1', '6312 ZZ NSK', 3]]),
      book('motors.xlsx', [
        ['Tag Number', 'Manufacture', 'Bearing (Coupling)', 'Bearing (Fan)', 'Type Motor', 'Motor Grade'],
        ['M-1', 'X', '6312 ZZ', '', 'Induction', 'B'],
        ['M-2', 'X', '6312 ZZ', 'No at name plate', 'Induction', 'B'],
      ]),
      book('overhaul.xlsx', [
        ['Tag No.', 2020, 2021, thisYear, 'Last Execute', 'Next Execute', 'Cycle', 'Remarks', 'Daily/SDM', 'SDM 2020'],
        ['M-1', '', 'O', 'O', thisYear, thisYear + 4, '4', '', 'SDM', 'v'],
        ['M-2', 'O ', '', '', 2020, 2024, '4', 'Demolished', 'Daily', ''],
      ]),
    ])
    expect(data.Maintenance_History.map((row) => [row['Source Equipment Tag'], row['Maintenance Year']]))
      .toEqual([['M-1', '2021'], ['M-1', String(thisYear)], ['M-2', '2020']])
    expect(data.Overhaul_Schedule[0]['Tracked History Years']).toBe('2020, 2021')
    expect(data.Overhaul_Schedule.map((row) => row['Schedule Status'])).toEqual(['', 'Cancelled'])
    expect(data.Equipment_Master.map((row) => row['Operating Status'])).toEqual(['', 'Demolished'])
    expect(data.Identification_Log).toHaveLength(0)
  })
})

describe('values', () => {
  it('parses quantities and formats local dates', () => {
    expect([parseQuantity('1,200'), parseQuantity(''), parseQuantity('x'), parseQuantity('2.5')]).toEqual([1200, null, null, 2.5])
    expect(localDateValue(new Date(2026, 11, 28, 0, 30))).toBe('2026-12-28')
  })
})
