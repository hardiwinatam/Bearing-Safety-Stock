import { describe, expect, it } from 'vitest'
import { emptyWorkbook } from '../data/sheets'
import type { DataRow } from '../types'
import { describeEdit, describeRecord, localTimeValue, recordedAt, recordedBy, stampNewRecords } from './changeLog'

function book() {
  const data = emptyWorkbook()
  data.Equipment_Master = [{ 'Equipment ID': 'EQ-1', 'Equipment Tag': '2AG-1725' }]
  data.Bearing_Master = [{ 'Bearing ID': 'BRG67', 'Bearing Code': '6308 ZZC3' }]
  data.Stock_Transactions = [{ 'Transaction ID': 'TXN-0001' }, { 'Transaction ID': 'TXN-A', [recordedAt]: '2026-12-01 08:00' }]
  return data
}
const now = new Date(2026, 11, 27, 9, 5)

describe('clock history', () => {
  it('uses the time of the device', () => expect(localTimeValue(now)).toBe('2026-12-27 09:05'))

  it('stamps only new records, and keeps an earlier time when a record is written again', () => {
    const rows: DataRow[] = [{ 'Transaction ID': 'TXN-0001', Quantity: 2 }, { 'Transaction ID': 'TXN-A', Quantity: 3 }, { 'Transaction ID': 'TXN-B' }]
    const updates = stampNewRecords(book(), { Stock_Transactions: rows, Inventory: [{ 'Inventory ID': 'I' }] }, 'BDW', now)
    expect(updates.Stock_Transactions?.map((row) => row[recordedAt])).toEqual([undefined, '2026-12-01 08:00', '2026-12-27 09:05'])
    expect(updates.Stock_Transactions?.map((row) => row[recordedBy])).toEqual([undefined, undefined, 'BDW'])
    expect(updates.Inventory).toEqual([{ 'Inventory ID': 'I' }])
  })

  it('puts the account on a new work order, but not on an older one that gets another number', () => {
    const data = book()
    data.Work_Orders = [{ 'Work Order ID': 'WO-1' }, { 'Work Order ID': 'WO-2', [recordedBy]: 'AZZ' }]
    const by = (rows: DataRow[]) => stampNewRecords(data, { Work_Orders: rows }, 'BDW', now).Work_Orders?.map((row) => row[recordedBy])
    expect(by([...data.Work_Orders, { 'Work Order ID': 'WO-3', [recordedBy]: '' }])).toEqual([undefined, 'AZZ', 'BDW'])
    expect(by([{ 'Work Order ID': 'MCCI-9' }, data.Work_Orders[1]])).toEqual([undefined, 'AZZ'])
  })

  it('names records and edits in words', () => {
    const data = book()
    expect(describeRecord(data, 'Stock_Transactions', { 'Transaction Type': 'Stock In', Quantity: 5, 'Bearing ID': 'BRG67' }, 'TXN-1')).toBe('Stock In 5 × 6308 ZZC3 (TXN-1)')
    expect(describeRecord(data, 'Work_Orders', { 'Equipment ID': 'EQ-1' }, 'WO-1')).toBe('2AG-1725 (WO-1)')
    expect(describeEdit(data, { 'Bearing List': 'BRG67 x1', Remarks: '' }, { 'Bearing List': 'BRG67 x3', Remarks: 'x' }))
      .toBe('Bearing List 1 × 6308 ZZC3 → 3 × 6308 ZZC3; Remarks empty → x')
  })
})
