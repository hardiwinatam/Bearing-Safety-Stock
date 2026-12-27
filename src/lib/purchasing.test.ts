import { describe, expect, it } from 'vitest'
import { emptyWorkbook } from '../data/sheets'
import type { WorkbookData } from '../types'
import { purchaseLists, receiveOrder, recordOrders } from './purchasing'

const start: WorkbookData = {
  ...emptyWorkbook(),
  Bearing_Master: [{ 'Bearing ID': 'B1', 'Bearing Code': '6308 ZZ' }, { 'Bearing ID': 'B2', 'Bearing Code': '6205' }],
  Inventory: [
    { 'Inventory ID': 'I1', 'Bearing ID': 'B1', 'Quantity On Hand': 1, 'Quantity On Order': '', 'Safety Stock': 5, 'Storage Location': 'A1' },
    { 'Inventory ID': 'I2', 'Bearing ID': 'B2', 'Quantity On Hand': 9, 'Quantity On Order': 0, 'Safety Stock': 2 },
  ],
}
const next = (data: WorkbookData, result: { updates: Partial<WorkbookData> | null }) => ({ ...data, ...result.updates }) as WorkbookData

describe('purchase list', () => {
  it('moves a bearing from the buy list to on order, and into stock when it arrives', () => {
    expect(purchaseLists(start).toBuy.map((item) => [item.name, item.toBuy, item.onHand])).toEqual([['6308 ZZ', 4, 1]])
    const ordered = next(start, recordOrders(start, [{ bearingId: 'B1', quantity: 4 }]))
    expect(purchaseLists(ordered).toBuy).toEqual([])
    expect(purchaseLists(ordered).onOrder.map((item) => [item.name, item.onOrder])).toEqual([['6308 ZZ', 4]])

    const partly = next(ordered, receiveOrder(ordered, { bearingId: 'B1', quantity: 3, date: '2026-12-27', remarks: 'PO 12' }))
    expect(partly.Inventory[0]).toMatchObject({ 'Quantity On Hand': 4, 'Quantity On Order': 1, 'Storage Location': 'A1' })
    expect(partly.Stock_Transactions).toHaveLength(1)
    expect(partly.Stock_Transactions[0]).toMatchObject({ 'Transaction Type': 'Stock In', Quantity: 3, 'Received From Order': 3, Remarks: 'PO 12' })
    const all = next(partly, receiveOrder(partly, { bearingId: 'B1', quantity: 1, date: '2026-12-28', remarks: '' }))
    expect(purchaseLists(all)).toEqual({ toBuy: [], onOrder: [] })
  })

  it('refuses quantities and bearings that cannot be right', () => {
    for (const quantity of [0, -1, 1.5, Number.NaN]) expect(recordOrders(start, [{ bearingId: 'B1', quantity }]).updates).toBeNull()
    expect(recordOrders(start, [{ bearingId: 'NONE', quantity: 1 }]).error).toContain('inventory record')
    expect(receiveOrder(start, { bearingId: 'B1', quantity: 1, date: '', remarks: '' }).updates).toBeNull()
  })
})
