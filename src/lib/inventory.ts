import type { DataRow } from '../types'
import { localDateValue, parseQuantity } from './values'

interface StockEffect {
  quantityOnHand: number
  quantityReserved: number
  authorizedAdjustment: boolean
}

interface StockReconciliation {
  inventory: DataRow[]
  spareMotors: DataRow[]
  /** The transaction to store. A Stock In records how much of it came from open orders, so it can be reversed. */
  transaction: DataRow | null
  error: string | null
}

function stockEffect(transaction: DataRow, reverse = false): StockEffect | string {
  const type = String(transaction['Transaction Type'] ?? '')
  const quantity = Number(transaction.Quantity)
  if (!Number.isFinite(quantity) || quantity === 0) return 'Enter a non-zero transaction quantity.'
  const sign = reverse ? -1 : 1
  switch (type) {
    case 'Stock In':
      if (quantity < 0) return 'Stock In quantity must be positive.'
      return { quantityOnHand: quantity * sign, quantityReserved: 0, authorizedAdjustment: false }
    case 'Stock Out':
      if (quantity < 0) return 'Stock Out quantity must be positive.'
      return { quantityOnHand: -quantity * sign, quantityReserved: 0, authorizedAdjustment: false }
    case 'Reservation':
      if (quantity < 0) return 'Reservation quantity must be positive.'
      return { quantityOnHand: 0, quantityReserved: quantity * sign, authorizedAdjustment: false }
    case 'Release Reservation':
      if (quantity < 0) return 'Release Reservation quantity must be positive.'
      return { quantityOnHand: 0, quantityReserved: -quantity * sign, authorizedAdjustment: false }
    case 'Stock Adjustment':
      if (!String(transaction['Authorized By'] ?? '').trim()) return 'Stock adjustments require an Authorized By value.'
      return { quantityOnHand: quantity * sign, quantityReserved: 0, authorizedAdjustment: true }
    default:
      return 'Select a valid stock transaction type.'
  }
}

function spareMotorEffect(transaction: DataRow, reverse = false): number | string {
  const type = String(transaction['Transaction Type'] ?? '')
  const quantity = Number(transaction.Quantity)
  if (!Number.isInteger(quantity) || quantity === 0) return 'Spare motor transaction quantity must be a non-zero whole number.'
  const sign = reverse ? -1 : 1
  switch (type) {
    case 'Stock In':
      if (quantity < 0) return 'Stock In quantity must be positive.'
      return quantity * sign
    case 'Stock Out':
      if (quantity < 0) return 'Stock Out quantity must be positive.'
      return -quantity * sign
    case 'Stock Adjustment':
      if (!String(transaction['Authorized By'] ?? '').trim()) return 'Stock adjustments require an Authorized By value.'
      return quantity * sign
    default:
      return 'Spare motors support Stock In, Stock Out, and Stock Adjustment transactions only.'
  }
}

export function reconcileStockTransaction(
  inventory: DataRow[],
  previous: DataRow | null,
  next: DataRow | null,
  spareMotors: DataRow[] = [],
): StockReconciliation {
  let storedTransaction = next
  const touchedBearingIds = new Set<string>()
  const updated = inventory.map((row) => ({ ...row }))
  const updatedSpareMotors = spareMotors.map((row) => ({ ...row }))
  const startingOnHand = new Map(updated.map((row) => [String(row['Bearing ID'] ?? ''), parseQuantity(row['Quantity On Hand']) ?? 0]))
  const effects: Array<{ transaction: DataRow; reverse: boolean }> = []
  if (previous) effects.push({ transaction: previous, reverse: true })
  if (next) effects.push({ transaction: next, reverse: false })
  const authorizedBearingIds = new Set<string>()
  const recoveringBearingIds = new Set<string>()

  for (const { transaction, reverse } of effects) {
    const itemType = String(transaction['Item Type'] ?? '').trim().toLowerCase()
    const bearingId = String(transaction['Bearing ID'] ?? '').trim()
    const spareMotorId = String(transaction['Spare Motor ID'] ?? '').trim()
    if (itemType && !['bearing', 'spare motor'].includes(itemType)) {
      return { inventory, spareMotors, transaction: next, error: 'Select Bearing or Spare Motor as the item type.' }
    }
    if (bearingId && spareMotorId) {
      return { inventory, spareMotors, transaction: next, error: 'A transaction cannot reference both a bearing and a spare motor.' }
    }
    const isSpareMotor = itemType === 'spare motor' || (!itemType && Boolean(spareMotorId))
    if (isSpareMotor) {
      const motor = updatedSpareMotors.find((row) => String(row['Spare Motor ID'] ?? '').trim() === spareMotorId)
      if (!spareMotorId || !motor) {
        return { inventory, spareMotors, transaction: next, error: `No spare motor record is linked to ${spareMotorId || '(blank)'}. Add its spare motor record first.` }
      }
      const quantityChange = spareMotorEffect(transaction, reverse)
      if (typeof quantityChange === 'string') return { inventory, spareMotors, transaction: next, error: quantityChange }
      const currentQuantity = Number(motor.Quantity ?? 0)
      const nextQuantity = currentQuantity + quantityChange
      if (!Number.isInteger(currentQuantity)) {
        return { inventory, spareMotors, transaction: next, error: `Spare motor ${spareMotorId} must have a valid whole-number quantity before a transaction.` }
      }
      if (nextQuantity < 0) {
        return { inventory, spareMotors, transaction: next, error: `This transaction would make spare motor ${spareMotorId} quantity negative.` }
      }
      motor.Quantity = nextQuantity
      if (transaction['Storage Location']) motor['Storage Location'] = transaction['Storage Location']
      if (nextQuantity === 0) {
        motor['Availability Status'] = String(transaction['Transaction Type']) === 'Stock Out' && !reverse
          ? 'Installed / In Service'
          : 'Unavailable'
      } else if (['unavailable', 'installed / in service'].includes(String(motor['Availability Status'] ?? '').toLowerCase())
        && (String(transaction['Transaction Type']) === 'Stock In' || reverse && String(transaction['Transaction Type']) === 'Stock Out')) {
        motor['Availability Status'] = 'Available'
      }
      continue
    }

    const inventoryRow = updated.find((row) => String(row['Bearing ID'] ?? '').trim() === bearingId)
    if (!bearingId || !inventoryRow) {
      return { inventory, spareMotors, transaction: next, error: `No inventory record is linked to bearing ${bearingId || '(blank)'}. Add its inventory record first.` }
    }
    const effect = stockEffect(transaction, reverse)
    if (typeof effect === 'string') return { inventory, spareMotors, transaction: next, error: effect }
    touchedBearingIds.add(bearingId)
    inventoryRow['Quantity On Hand'] = (parseQuantity(inventoryRow['Quantity On Hand']) ?? 0) + effect.quantityOnHand
    inventoryRow['Quantity Reserved'] = (parseQuantity(inventoryRow['Quantity Reserved']) ?? 0) + effect.quantityReserved
    if (String(transaction['Transaction Type']) === 'Stock In') {
      const onOrder = parseQuantity(inventoryRow['Quantity On Order']) ?? 0
      if (reverse) {
        const received = parseQuantity(transaction['Received From Order']) ?? 0
        if (received > 0) inventoryRow['Quantity On Order'] = onOrder + received
      } else {
        const received = Math.min(Math.max(onOrder, 0), effect.quantityOnHand)
        if (received > 0) inventoryRow['Quantity On Order'] = onOrder - received
        storedTransaction = { ...transaction, 'Received From Order': received || '' }
      }
    }
    if (effect.authorizedAdjustment && !reverse) authorizedBearingIds.add(bearingId)
    if (effect.authorizedAdjustment && reverse) authorizedBearingIds.delete(bearingId)
    if (!reverse && String(transaction['Transaction Type']) === 'Stock In'
      && (startingOnHand.get(bearingId) ?? 0) < 0
      && Number(inventoryRow['Quantity On Hand']) > (startingOnHand.get(bearingId) ?? 0)) {
      recoveringBearingIds.add(bearingId)
    }
    if (transaction['Storage Location']) inventoryRow['Storage Location'] = transaction['Storage Location']
    if (!reverse) inventoryRow['Last Updated'] = transaction['Transaction Date'] || localDateValue()
  }

  for (const row of updated) {
    const bearingId = String(row['Bearing ID'] ?? '').trim()
    if (!touchedBearingIds.has(bearingId)) continue
    const onHand = parseQuantity(row['Quantity On Hand']) ?? 0
    const reserved = parseQuantity(row['Quantity Reserved']) ?? 0
    const onOrder = parseQuantity(row['Quantity On Order']) ?? 0
    if (reserved < 0) return { inventory, spareMotors, transaction: next, error: `Cannot release more ${bearingId} stock than is reserved.` }
    if (onHand < 0 && !authorizedBearingIds.has(bearingId) && !recoveringBearingIds.has(bearingId)) {
      return { inventory, spareMotors, transaction: next, error: `This transaction would make ${bearingId} stock negative. Use an authorized Stock Adjustment to reconcile it.` }
    }
    if (reserved > (onHand < 0 ? 0 : onHand + onOrder)) return { inventory, spareMotors, transaction: next, error: `Reservation for ${bearingId} exceeds its available on-hand and on-order stock.` }
  }
  return { inventory: updated, spareMotors: updatedSpareMotors, transaction: storedTransaction, error: null }
}
