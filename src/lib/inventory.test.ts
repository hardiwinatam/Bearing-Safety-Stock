import { describe, expect, it } from 'vitest'
import { reconcileStockTransaction } from './inventory'
import type { DataRow } from '../types'

const inventory: DataRow[] = [{
  'Inventory ID': 'INV-1',
  'Bearing ID': 'BRG-1',
  'Quantity On Hand': 5,
  'Quantity Reserved': 1,
  'Quantity On Order': 2,
  'Last Updated': '2026-01-01',
}]

const transaction = (type: string, quantity: number, authorizedBy = ''): DataRow => ({
  'Bearing ID': 'BRG-1',
  'Transaction Type': type,
  Quantity: quantity,
  'Authorized By': authorizedBy,
  'Transaction Date': '2026-02-01',
})

describe('stock transaction reconciliation', () => {
  it('updates stock on hand and reservations for valid transactions', () => {
    const stockOut = reconcileStockTransaction(inventory, null, transaction('Stock Out', 2))
    expect(stockOut.error).toBeNull()
    expect(stockOut.inventory[0]['Quantity On Hand']).toBe(3)

    const reservation = reconcileStockTransaction(inventory, null, transaction('Reservation', 2))
    expect(reservation.error).toBeNull()
    expect(reservation.inventory[0]['Quantity Reserved']).toBe(3)
  })

  it('rejects negative stock and oversubscribed reservations without mutating input', () => {
    const negative = reconcileStockTransaction(inventory, null, transaction('Stock Out', 6))
    expect(negative.error).toContain('would make BRG-1 stock negative')
    expect(negative.inventory[0]['Quantity On Hand']).toBe(5)

    const oversubscribed = reconcileStockTransaction(inventory, null, transaction('Reservation', 7))
    expect(oversubscribed.error).toContain('exceeds its available')
    expect(inventory[0]['Quantity Reserved']).toBe(1)
  })

  it('requires an authorization for signed stock adjustments', () => {
    const unauthorized = reconcileStockTransaction(inventory, null, transaction('Stock Adjustment', -8))
    expect(unauthorized.error).toContain('require an Authorized By')

    const uncommittedStock: DataRow[] = [{ ...inventory[0], 'Quantity Reserved': 0, 'Quantity On Order': 0 }]
    const authorized = reconcileStockTransaction(uncommittedStock, null, transaction('Stock Adjustment', -8, 'Shift supervisor'))
    expect(authorized.error).toBeNull()
    expect(authorized.inventory[0]['Quantity On Hand']).toBe(-3)

    const restocked = reconcileStockTransaction(authorized.inventory, null, transaction('Stock In', 2))
    expect(restocked.error).toBeNull()
    expect(restocked.inventory[0]['Quantity On Hand']).toBe(-1)
  })

  it('updates spare motor quantity through the same auditable transaction ledger', () => {
    const spareMotors: DataRow[] = [{
      'Spare Motor ID': 'SP-1',
      'Availability Status': 'Available',
      Quantity: 2,
    }]
    const stockOut = reconcileStockTransaction(inventory, null, {
      'Item Type': 'Spare Motor',
      'Spare Motor ID': 'SP-1',
      'Transaction Type': 'Stock Out',
      Quantity: 1,
    }, spareMotors)

    expect(stockOut.error).toBeNull()
    expect(stockOut.spareMotors[0].Quantity).toBe(1)

    const lastUnit = reconcileStockTransaction(inventory, null, {
      'Item Type': 'Spare Motor',
      'Spare Motor ID': 'SP-1',
      'Transaction Type': 'Stock Out',
      Quantity: 2,
    }, spareMotors)
    expect(lastUnit.error).toBeNull()
    expect(lastUnit.spareMotors[0].Quantity).toBe(0)
    expect(lastUnit.spareMotors[0]['Availability Status']).toBe('Installed / In Service')

    const overdrawn = reconcileStockTransaction(inventory, null, {
      'Item Type': 'Spare Motor',
      'Spare Motor ID': 'SP-1',
      'Transaction Type': 'Stock Out',
      Quantity: 3,
    }, spareMotors)
    expect(overdrawn.error).toContain('quantity negative')
    expect(spareMotors[0].Quantity).toBe(2)
  })
})
