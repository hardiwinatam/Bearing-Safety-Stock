import type { DataRow, WorkbookData } from '../types'
import { bearingAreas } from './areas'
import { bearingName } from './items'
import { reconcileStockTransaction } from './inventory'
import { demandClasses, type OverhaulClass } from './overhaulClasses'
import { newRecordId } from './recordId'
import { calculateSafetyStock, getBearingPurchaseAlerts } from './safetyStock'
import { parseQuantity } from './values'

export interface PurchaseItem {
  bearingId: string
  name: string
  /** Units to buy to reach the stock target. What is on order already is taken off. */
  toBuy: number
  onHand: number
  onOrder: number
  target: number | null
  areas: string[]
  classes: OverhaulClass[]
}

export type PurchaseResult = { updates: Partial<WorkbookData>; error: '' } | { updates: null; error: string }

const text = (value: unknown): string => String(value ?? '').trim()
const isWhole = (quantity: number): boolean => Number.isInteger(quantity) && quantity > 0
const failed = (error: string): PurchaseResult => ({ updates: null, error })

function stockRow(data: WorkbookData, bearingId: string): DataRow | undefined {
  return (data.Inventory ?? []).find((row) => text(row['Bearing ID']) === bearingId)
}

/** Bearings to buy, as on the Dashboard, and bearings that were ordered but did not arrive yet. */
export function purchaseLists(data: WorkbookData): { toBuy: PurchaseItem[]; onOrder: PurchaseItem[] } {
  const areas = bearingAreas(data)
  const names = new Map((data.Bearing_Master ?? []).map((row) => [text(row['Bearing ID']), bearingName(row)]))
  const results = calculateSafetyStock(data, '95%')
  const byId = new Map(results.map((result) => [result.bearingId, result]))
  const item = (bearingId: string, toBuy: number): PurchaseItem => {
    const stock = stockRow(data, bearingId)
    const result = byId.get(bearingId)
    return {
      bearingId, toBuy, name: names.get(bearingId) || bearingId,
      onHand: parseQuantity(stock?.['Quantity On Hand']) ?? 0,
      onOrder: parseQuantity(stock?.['Quantity On Order']) ?? 0,
      target: result?.stockingTarget ?? null,
      classes: result ? demandClasses(result) : ['none'],
      areas: [...areas.get(bearingId) ?? []].sort((left, right) => left.localeCompare(right, 'en', { numeric: true })),
    }
  }
  const byName = (left: PurchaseItem, right: PurchaseItem) => left.name.localeCompare(right.name, 'en', { numeric: true })
  return {
    toBuy: getBearingPurchaseAlerts(results).map((alert) => item(alert.bearingId, alert.netProcurement ?? 0)).sort(byName),
    onOrder: [...new Set((data.Inventory ?? []).filter((row) => (parseQuantity(row['Quantity On Order']) ?? 0) > 0).map((row) => text(row['Bearing ID'])))]
      .map((id) => item(id, byId.get(id)?.netProcurement ?? 0)).sort(byName),
  }
}

/** Adds ordered bearings to the quantity on order. */
export function recordOrders(data: WorkbookData, orders: Array<{ bearingId: string; quantity: number }>): PurchaseResult {
  if (!orders.length || orders.some((order) => !isWhole(order.quantity))) return failed('Enter a whole number above zero.')
  const quantities = new Map(orders.map((order) => [stockRow(data, order.bearingId), order.quantity]))
  if (quantities.has(undefined)) return failed('This bearing has no inventory record. Add its inventory record first.')
  return {
    updates: {
      Inventory: (data.Inventory ?? []).map((row) => quantities.has(row)
        ? { ...row, 'Quantity On Order': (parseQuantity(row['Quantity On Order']) ?? 0) + (quantities.get(row) ?? 0) }
        : row),
    },
    error: '',
  }
}

/** Puts a delivery in stock with a Stock In record, and takes it off the quantity on order. */
export function receiveOrder(data: WorkbookData, delivery: { bearingId: string; quantity: number; date: string; remarks: string }): PurchaseResult {
  if (!isWhole(delivery.quantity)) return failed('Enter a whole number above zero.')
  if (!delivery.date) return failed('Enter the date that the bearings arrived.')
  const transactions = data.Stock_Transactions ?? []
  const result = reconcileStockTransaction(data.Inventory ?? [], null, {
    'Transaction ID': newRecordId('Stock_Transactions', new Set(transactions.map((row) => text(row['Transaction ID'])))),
    'Item Type': 'Bearing', 'Bearing ID': delivery.bearingId, 'Spare Motor ID': '', 'Transaction Type': 'Stock In',
    Quantity: delivery.quantity, 'Work Order ID': '', 'Transaction Date': delivery.date, 'Storage Location': '', 'Authorized By': '',
    Remarks: delivery.remarks.trim() || 'Order received.',
  }, data.Spare_Motor ?? [])
  if (result.error || !result.transaction) return failed(result.error || 'Unable to receive this order.')
  return { updates: { Inventory: result.inventory, Stock_Transactions: [...transactions, result.transaction] }, error: '' }
}
