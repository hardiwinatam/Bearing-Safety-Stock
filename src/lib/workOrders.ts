import { formatBearingList, isOverhaul, parseBearingList, type BearingListItem } from './bearingList'
import { isInductionMotor, overhaulClassFromMotorGrade } from './equipment'
import { reconcileStockTransaction } from './inventory'
import { localDateValue, parseQuantity } from './values'
import { findScheduleForOrder, issuedForOrder, reservedForOrder } from './safetyStock'
import type { DataRow, WorkbookData } from '../types'

export interface WorkOrderBearingDemand {
  bearingId: string
  bearingCode: string
  quantity: number
}

export interface WorkOrderCompletion {
  actualDate: string
  maintenanceCategory: string
  remarks: string
  spareMotorId: string
  spareMotorQuantity: number
}

export interface WorkOrderCompletionResult {
  updates: Partial<WorkbookData> | null
  error: string | null
}

const idText = (value: string): string => value.replace(/[^a-z0-9-]/gi, '-').replace(/-+/g, '-')

/** Start of the ID of every stock transaction that completing this order creates. */
const transactionPrefix = (workOrderId: string): string => idText(`TXN-${workOrderId}-`)

function uniqueId(prefix: string, value: string, existing: Set<string>): string {
  const base = idText(`${prefix}-${value}`)
  let candidate = base
  let suffix = 2
  while (existing.has(candidate)) candidate = `${base}-${suffix++}`
  existing.add(candidate)
  return candidate
}

/** The motor's own bearings that can be issued from stock, and the positions that still need a choice. */
export function motorBearings(data: WorkbookData, equipmentId: string): {
  items: WorkOrderBearingDemand[]
  unresolved: Array<{ position: string; label: string }>
} {
  const codes = new Map((data.Bearing_Master ?? [])
    .map((bearing) => [String(bearing['Bearing ID'] ?? ''), String(bearing['Bearing Code'] ?? '').trim()]))
  const stocked = new Set((data.Inventory ?? []).map((row) => String(row['Bearing ID'] ?? '').trim()))
  const items = new Map<string, WorkOrderBearingDemand>()
  const unresolved: Array<{ position: string; label: string }> = []
  for (const mapping of data.Bearing_Mapping ?? []) {
    if (String(mapping['Equipment ID'] ?? '') !== equipmentId) continue
    const bearingId = String(mapping['Bearing ID'] ?? '').trim()
    const bearingCode = codes.get(bearingId) ?? ''
    const quantity = Number(mapping['Quantity per Position'])
    if (String(mapping['Identification Status'] ?? '').trim().toLowerCase() === 'unidentified'
      || String(mapping['Verification Status'] ?? '').trim().toLowerCase() === 'rejected'
      || bearingId.startsWith('OBS-BRG-') || !bearingCode || !stocked.has(bearingId)
      || !Number.isInteger(quantity) || quantity <= 0) {
      unresolved.push({ position: String(mapping['Bearing Position'] ?? ''), label: bearingCode })
      continue
    }
    const current = items.get(bearingId) ?? { bearingId, bearingCode, quantity: 0 }
    current.quantity += quantity
    items.set(bearingId, current)
  }
  return { items: [...items.values()], unresolved }
}

export function getWorkOrderBearingDemand(
  data: WorkbookData,
  workOrder: DataRow,
): { items: WorkOrderBearingDemand[]; error: string | null } {
  const workOrderId = String(workOrder['Work Order ID'] ?? '').trim()
  const equipmentId = String(workOrder['Equipment ID'] ?? '').trim()
  const equipment = (data.Equipment_Master ?? []).find((row) => String(row['Equipment ID'] ?? '') === equipmentId)
  if (!equipmentId || !equipment || !isInductionMotor(equipment['Equipment Type'])) {
    return { items: [], error: `Work order ${workOrderId || '(unknown)'} must reference an induction motor.` }
  }

  const bearingById = new Map((data.Bearing_Master ?? [])
    .map((bearing) => [String(bearing['Bearing ID'] ?? ''), String(bearing['Bearing Code'] ?? '').trim()]))
  const list = parseBearingList(workOrder['Bearing List'])
  if (list.error) return { items: [], error: list.error }
  if (list.items) {
    const stocked = new Set((data.Inventory ?? []).map((row) => String(row['Bearing ID'] ?? '').trim()))
    const missing = list.items.find((item) => !bearingById.get(item.bearingId) || !stocked.has(item.bearingId))
    if (missing) return { items: [], error: `Bearing ${bearingById.get(missing.bearingId) || missing.bearingId} has no stock record. Remove it from the list or add its inventory record first.` }
    return { items: list.items.map((item) => ({ ...item, bearingCode: bearingById.get(item.bearingId) ?? '' })), error: null }
  }

  const demandById = new Map<string, WorkOrderBearingDemand>()
  // Only an overhaul replaces the motor's own bearings by default.
  for (const mapping of isOverhaul(workOrder) ? data.Bearing_Mapping ?? [] : []) {
    if (String(mapping['Equipment ID'] ?? '') !== equipmentId) continue
    const bearingId = String(mapping['Bearing ID'] ?? '').trim()
    const identification = String(mapping['Identification Status'] ?? '').trim().toLowerCase()
    const verification = String(mapping['Verification Status'] ?? '').trim().toLowerCase()
    if (identification === 'unidentified' || verification === 'rejected' || bearingId.startsWith('OBS-BRG-')) {
      return { items: [], error: `The motor data for ${String(equipment['Equipment Tag'] || equipmentId)} does not say which stock bearing fits every position. Choose the bearings in the list.` }
    }
    const bearingCode = bearingById.get(bearingId)
    if (!bearingId || !bearingCode) {
      return { items: [], error: `A mapped bearing for ${String(equipment['Equipment Tag'] || equipmentId)} has no stock bearing code.` }
    }
    const quantity = Number(mapping['Quantity per Position'])
    if (!Number.isInteger(quantity) || quantity <= 0) {
      return { items: [], error: `The mapped quantity for bearing ${bearingCode} must be a positive whole number.` }
    }
    const current = demandById.get(bearingId) ?? { bearingId, bearingCode, quantity: 0 }
    current.quantity += quantity
    demandById.set(bearingId, current)
  }

  const requiredBearing = String(workOrder['Required Bearing'] ?? '').trim()
  if (requiredBearing) {
    const bearing = [...bearingById.entries()].find(([, code]) => code === requiredBearing)
    if (!bearing) return { items: [], error: `Required bearing ${requiredBearing} is not in the bearing master.` }
    const rawRequiredQuantity = String(workOrder['Required Quantity'] ?? '').trim()
    const mappedQuantity = demandById.get(bearing[0])?.quantity ?? 0
    if (rawRequiredQuantity) {
      const requiredQuantity = Number(rawRequiredQuantity)
      if (!Number.isInteger(requiredQuantity) || requiredQuantity <= 0) {
        return { items: [], error: `Required quantity for ${requiredBearing} must be a positive whole number.` }
      }
      demandById.set(bearing[0], { bearingId: bearing[0], bearingCode: requiredBearing, quantity: requiredQuantity })
    } else if (!mappedQuantity) {
      return { items: [], error: `Enter a positive required quantity for ${requiredBearing}.` }
    }
  }

  const items = [...demandById.values()].sort((left, right) => left.bearingCode.localeCompare(right.bearingCode))
  if (!items.length && !isOverhaul(workOrder)) return { items, error: null }
  if (!items.length) return { items, error: 'No mapped bearing stock was found for this motor. Add a bearing mapping before completing the overhaul.' }
  const inventoryIds = new Set((data.Inventory ?? []).map((row) => String(row['Bearing ID'] ?? '').trim()))
  const missingInventory = items.find((item) => !inventoryIds.has(item.bearingId))
  if (missingInventory) {
    return { items: [], error: `No inventory record is linked to bearing ${missingInventory.bearingCode}. Add its inventory record first.` }
  }
  return { items, error: null }
}

export const isClosedOrder = (order: DataRow): boolean =>
  ['completed', 'cancelled'].includes(String(order['Maintenance Status'] ?? '').trim().toLowerCase())

/**
 * The bearings that an order should take out of stock. A blank list means the motor's own bearings for an
 * overhaul, and none for other work.
 */
export function orderBearings(data: WorkbookData, order: DataRow): { items: BearingListItem[]; error: string | null } {
  const list = parseBearingList(order['Bearing List'])
  if (list.error || list.items) return { items: list.items ?? [], error: list.error }
  const demand = getWorkOrderBearingDemand(data, order)
  const items = demand.error && isOverhaul(order) ? motorBearings(data, String(order['Equipment ID'] ?? '')).items : demand.items
  return { items: items.map(({ bearingId, quantity }) => ({ bearingId, quantity })), error: null }
}

/** Bearings of an open order that are not out of stock yet, because there was not enough or it is an older order. */
export function missingForOrder(data: WorkbookData, order: DataRow): BearingListItem[] {
  if (isClosedOrder(order)) return []
  const orderId = String(order['Work Order ID'] ?? '').trim()
  return orderBearings(data, order).items
    .map((item) => ({ ...item, quantity: item.quantity - issuedForOrder(data.Stock_Transactions ?? [], orderId, item.bearingId) }))
    .filter((item) => item.quantity > 0)
}

export interface OrderStockResult {
  updates: Partial<WorkbookData> | null
  error: string | null
  /** Bearings that could not be taken because there is not enough stock. */
  short: BearingListItem[]
}

/**
 * Makes the stock match a work order: its bearings leave stock while it is open or completed, and return
 * when it is cancelled or deleted. `previous` is the stored order, `next` the order to be stored.
 * What is out already for this order is never taken twice.
 */
export function syncOrderStock(data: WorkbookData, previous: DataRow | null, next: DataRow | null): OrderStockResult {
  const failed = (error: string): OrderStockResult => ({ updates: null, error, short: [] })
  const today = localDateValue()
  const previousId = String(previous?.['Work Order ID'] ?? '').trim()
  const orderId = String(next?.['Work Order ID'] ?? '').trim()
  let inventory = data.Inventory ?? []
  const automatic = new Map((data.Stock_Transactions ?? [])
    .filter((row) => previousId && String(row['Work Order ID'] ?? '').trim() === previousId
      && row['Transaction Type'] === 'Stock Out' && String(row['Bearing ID'] ?? '').trim()
      && String(row['Transaction ID'] ?? '').startsWith(transactionPrefix(previousId)))
    .map((row) => [String(row['Bearing ID']).trim(), row]))
  for (const row of automatic.values()) {
    const returned = reconcileStockTransaction(inventory, { ...row, 'Storage Location': '' }, null)
    if (returned.error) return failed(returned.error)
    inventory = returned.inventory
  }
  const replaced = new Set(automatic.values())
  const kept = (data.Stock_Transactions ?? []).filter((row) => !replaced.has(row))
  const added: DataRow[] = []
  const short: BearingListItem[] = []

  if (next && String(next['Maintenance Status'] ?? '').trim().toLowerCase() !== 'cancelled') {
    const wanted = orderBearings(data, next)
    if (wanted.error) return failed(wanted.error)
    const ids = new Set(kept.map((row) => String(row['Transaction ID'] ?? '')))
    const equipment = (data.Equipment_Master ?? []).find((row) => row['Equipment ID'] === next['Equipment ID'])
    const codes = new Map((data.Bearing_Master ?? []).map((row) => [String(row['Bearing ID'] ?? ''), String(row['Bearing Code'] ?? '')]))
    const base = {
      'Item Type': 'Bearing', 'Spare Motor ID': '', 'Work Order ID': orderId, 'Transaction Date': today, 'Authorized By': '',
    }
    // The order takes its bearings now, so a reservation for it is not needed any more.
    const reservedIds = new Set(kept.filter((row) => String(row['Work Order ID'] ?? '').trim() === orderId)
      .map((row) => String(row['Bearing ID'] ?? '').trim()).filter(Boolean))
    for (const bearingId of reservedIds) {
      const reserved = reservedForOrder(kept, orderId, bearingId)
      if (reserved <= 0) continue
      const release: DataRow = {
        ...base,
        'Transaction ID': uniqueId('TXN', `${orderId}-${bearingId}-release`, ids),
        'Bearing ID': bearingId,
        'Transaction Type': 'Release Reservation',
        Quantity: reserved,
        'Storage Location': '',
        Remarks: `Reservation closed by work order ${orderId}.`,
      }
      const released = reconcileStockTransaction(inventory, null, release)
      if (released.error) return failed(released.error)
      inventory = released.inventory
      added.push(release)
    }
    for (const { bearingId, quantity } of wanted.items) {
      const stock = inventory.find((row) => String(row['Bearing ID'] ?? '').trim() === bearingId)
      if (!stock || !codes.get(bearingId)) {
        return failed(`Bearing ${codes.get(bearingId) || bearingId} has no stock record. Remove it from the list or add its inventory record first.`)
      }
      // A Stock Out that someone entered by hand for this order counts as taken.
      const needed = quantity - issuedForOrder(kept, orderId, bearingId)
      if (needed <= 0) continue
      const free = Math.floor((parseQuantity(stock['Quantity On Hand']) ?? 0) - (parseQuantity(stock['Quantity Reserved']) ?? 0))
      const taken = Math.min(needed, Math.max(0, free))
      if (taken < needed) short.push({ bearingId, quantity: needed - taken })
      if (!taken) continue
      const earlier = automatic.get(bearingId)
      const issue: DataRow = {
        ...base,
        'Transaction ID': uniqueId('TXN', `${orderId}-${bearingId}`, ids),
        'Bearing ID': bearingId,
        'Transaction Type': 'Stock Out',
        Quantity: taken,
        'Transaction Date': earlier?.['Transaction Date'] || today,
        'Storage Location': String(stock['Storage Location'] ?? ''),
        Remarks: `Bearing issued for ${String(next['Maintenance Type'] || 'Overhaul')} on ${String(equipment?.['Equipment Tag'] || next['Equipment ID'])}.`,
      }
      const issued = reconcileStockTransaction(inventory, null, { ...issue, 'Transaction Date': today })
      if (issued.error) return failed(issued.error)
      inventory = issued.inventory
      added.push(issue)
    }
  }

  const unchanged = added.length === automatic.size && added.every((row) => {
    const earlier = automatic.get(String(row['Bearing ID']))
    return earlier && earlier['Transaction ID'] === row['Transaction ID'] && Number(earlier.Quantity) === row.Quantity
  })
  return { updates: unchanged ? {} : { Inventory: inventory, Stock_Transactions: [...kept, ...added] }, error: null, short }
}

export function availableCompatibleSpareMotors(data: WorkbookData, equipmentId: string): DataRow[] {
  const compatibleIds = new Set((data.Spare_Compatibility ?? [])
    .filter((compatibility) =>
      String(compatibility['Equipment ID'] ?? '') === equipmentId
      && String(compatibility['Approval Status'] ?? '').toLowerCase() === 'approved'
      && String(compatibility['Operational Suitability'] ?? '').toLowerCase() === 'suitable'
      && ['Voltage Compatible', 'Frequency Compatible', 'RPM Compatible', 'Frame Compatible', 'Mounting Compatible', 'Shaft Compatible', 'Electrical Compatible']
        .every((column) => String(compatibility[column] ?? '').toLowerCase() === 'yes'),
    )
    .map((compatibility) => String(compatibility['Spare Motor ID'] ?? '')),
  )
  return (data.Spare_Motor ?? []).filter((motor) =>
    compatibleIds.has(String(motor['Spare Motor ID'] ?? ''))
    && String(motor['Availability Status'] ?? '').toLowerCase() === 'available'
    && Number.isInteger(Number(motor.Quantity))
    && Number(motor.Quantity) > 0,
  )
}

export function completeWorkOrder(
  data: WorkbookData,
  workOrder: DataRow,
  completion: WorkOrderCompletion,
): WorkOrderCompletionResult {
  const workOrderId = String(workOrder['Work Order ID'] ?? '').trim()
  const equipmentId = String(workOrder['Equipment ID'] ?? '').trim()
  const status = String(workOrder['Maintenance Status'] ?? '').toLowerCase()
  const equipment = (data.Equipment_Master ?? []).find((row) => String(row['Equipment ID'] ?? '') === equipmentId)
  if (!workOrderId) return { updates: null, error: 'Work Order ID is required.' }
  if (['completed', 'cancelled'].includes(status)) return { updates: null, error: 'This work order is already completed or cancelled.' }
  if ((data.Maintenance_History ?? []).some((row) => String(row['Work Order ID'] ?? '').trim() === workOrderId)) {
    return { updates: null, error: `Work order ${workOrderId} already has linked maintenance history. Review those records before processing it again.` }
  }
  const dateParts = completion.actualDate.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const actualDate = dateParts
    ? new Date(Date.UTC(Number(dateParts[1]), Number(dateParts[2]) - 1, Number(dateParts[3])))
    : null
  if (!actualDate || actualDate.toISOString().slice(0, 10) !== completion.actualDate) {
    return { updates: null, error: 'Enter the actual completion date.' }
  }
  if (!completion.maintenanceCategory.trim()) {
    return { updates: null, error: 'Select the maintenance category.' }
  }
  const gradeClass = overhaulClassFromMotorGrade(equipment?.['Motor Grade'])
  const shutdownCategory = /shutdown|sdm/i.test(completion.maintenanceCategory)
  if (gradeClass === 'SDM' && !shutdownCategory) {
    return { updates: null, error: 'Grade A motors must use the SDM maintenance category.' }
  }
  if (gradeClass === 'Daily' && shutdownCategory) {
    return { updates: null, error: 'Grade B, C, and D motors must use a Daily maintenance category.' }
  }

  const demand = getWorkOrderBearingDemand(data, workOrder)
  if (demand.error) return { updates: null, error: demand.error }

  const quantityToIssue = completion.spareMotorId ? completion.spareMotorQuantity : 0
  let spareMotor: DataRow | undefined
  if (completion.spareMotorId) {
    spareMotor = availableCompatibleSpareMotors(data, equipmentId)
      .find((motor) => String(motor['Spare Motor ID'] ?? '') === completion.spareMotorId)
    if (!spareMotor) return { updates: null, error: 'Select an available spare motor approved for this equipment.' }
    if (!Number.isInteger(quantityToIssue) || quantityToIssue <= 0
      || quantityToIssue > Number(spareMotor.Quantity)) {
      return { updates: null, error: 'Spare motor quantity must be a positive whole number within available stock.' }
    }
  }

  const existingHistoryIds = new Set((data.Maintenance_History ?? []).map((row) => String(row['History ID'] ?? '')))
  // The bearings left stock when the order was saved. This only takes what is still missing or was changed.
  const stock = syncOrderStock(data, workOrder, { ...workOrder, 'Bearing List': formatBearingList(demand.items) })
  if (stock.error || !stock.updates) return { updates: null, error: stock.error }
  if (stock.short.length) {
    const codes = new Map(demand.items.map((item) => [item.bearingId, item.bearingCode]))
    return {
      updates: null,
      error: `Not enough stock: ${stock.short.map((item) => `${item.quantity} × ${codes.get(item.bearingId)}`).join(', ')} missing. Record the Stock In first, or change the bearing list. Stock that is reserved for other work does not count.`,
    }
  }
  const inventory = stock.updates.Inventory ?? data.Inventory ?? []
  let transactions = stock.updates.Stock_Transactions ?? data.Stock_Transactions ?? []
  let spareMotors = data.Spare_Motor ?? []
  if (spareMotor) {
    const transaction: DataRow = {
      'Transaction ID': uniqueId('TXN', `${workOrderId}-${completion.spareMotorId}`, new Set(transactions.map((row) => String(row['Transaction ID'] ?? '')))),
      'Item Type': 'Spare Motor',
      'Bearing ID': '',
      'Spare Motor ID': completion.spareMotorId,
      'Transaction Type': 'Stock Out',
      Quantity: quantityToIssue,
      'Work Order ID': workOrderId,
      'Transaction Date': completion.actualDate,
      'Storage Location': String(spareMotor['Storage Location'] ?? ''),
      'Authorized By': '',
      Remarks: `Spare motor issued for ${String(equipment?.['Equipment Tag'] || equipmentId)}.`,
    }
    const reconciliation = reconcileStockTransaction(inventory, null, transaction, spareMotors)
    if (reconciliation.error) return { updates: null, error: reconciliation.error }
    spareMotors = reconciliation.spareMotors
    transactions = [...transactions, transaction]
  }

  const maintenanceHistory = [
    ...(data.Maintenance_History ?? []),
    // An overhaul without new bearings still gets one history record, with a quantity of 0.
    ...(demand.items.length ? demand.items : [{ bearingId: 'none', bearingCode: '', quantity: 0 }]).map((item) => ({
      'History ID': uniqueId('HIST', `${workOrderId}-${item.bearingId}`, existingHistoryIds),
      'Equipment ID': equipmentId,
      'Maintenance Category': completion.maintenanceCategory,
      'Maintenance Type': String(workOrder['Maintenance Type'] || 'Overhaul'),
      'Maintenance Date': completion.actualDate,
      'Bearing Code': item.bearingCode,
      'Quantity Replaced': item.quantity,
      'Work Order ID': workOrderId,
      Remarks: completion.remarks.trim() || String(workOrder.Remarks ?? ''),
      'Maintenance Year': completion.actualDate.slice(0, 4),
      'Source Equipment Tag': String(equipment?.['Equipment Tag'] ?? ''),
      'History Source': 'Work Order',
    })),
  ]
  const completedSchedule = findScheduleForOrder(workOrder, data.Overhaul_Schedule ?? [])
  // Kept on the order, so that the completion can be undone later.
  const beforeCompletion = JSON.stringify({
    status: workOrder['Maintenance Status'],
    schedule: completedSchedule && {
      'Schedule Status': completedSchedule['Schedule Status'] ?? '',
      'Last Overhaul Date': completedSchedule['Last Overhaul Date'] ?? '',
      'Last Overhaul Year': completedSchedule['Last Overhaul Year'] ?? '',
    },
  })
  const workOrders = (data.Work_Orders ?? []).map((row) =>
    String(row['Work Order ID'] ?? '') === workOrderId
      ? {
        ...row,
        'Maintenance Status': 'Completed',
        'Maintenance Category': completion.maintenanceCategory,
        'Actual Date': completion.actualDate,
        'Bearing List': formatBearingList(demand.items),
        'Before Completion': beforeCompletion,
        ...(completedSchedule ? { 'Schedule ID': completedSchedule['Schedule ID'] } : {}),
      }
      : row,
  )
  const schedules = (data.Overhaul_Schedule ?? []).map((schedule) =>
    schedule === completedSchedule
      ? { ...schedule, 'Schedule Status': 'Completed', 'Last Overhaul Date': completion.actualDate, 'Last Overhaul Year': completion.actualDate.slice(0, 4) }
      : schedule,
  )

  return {
    updates: {
      Work_Orders: workOrders,
      Maintenance_History: maintenanceHistory,
      Stock_Transactions: transactions,
      Inventory: inventory,
      Spare_Motor: spareMotors,
      Overhaul_Schedule: schedules,
    },
    error: null,
  }
}

/**
 * Opens a completed work order again: its spare motor returns to stock, and its history and schedule
 * completion are removed. Its bearings stay out of stock, as for every open order.
 */
export function undoWorkOrderCompletion(data: WorkbookData, workOrder: DataRow): WorkOrderCompletionResult {
  const workOrderId = String(workOrder['Work Order ID'] ?? '').trim()
  if (!workOrderId || String(workOrder['Maintenance Status'] ?? '').toLowerCase() !== 'completed') {
    return { updates: null, error: 'Only a completed work order can be undone.' }
  }
  // Records that someone linked to the order by hand have another kind of ID and stay.
  const prefix = transactionPrefix(workOrderId)
  const issued = (data.Stock_Transactions ?? []).filter((row) => String(row['Work Order ID'] ?? '').trim() === workOrderId
    && row['Item Type'] === 'Spare Motor' && String(row['Transaction ID'] ?? '').startsWith(prefix))
  let inventory = data.Inventory ?? []
  let spareMotors = data.Spare_Motor ?? []
  for (const transaction of issued) {
    const reconciliation = reconcileStockTransaction(inventory, transaction, null, spareMotors)
    if (reconciliation.error) return { updates: null, error: reconciliation.error }
    inventory = reconciliation.inventory
    spareMotors = reconciliation.spareMotors
  }
  const history = (data.Maintenance_History ?? []).filter((row) =>
    String(row['Work Order ID'] ?? '').trim() !== workOrderId || row['History Source'] !== 'Work Order')
  const before = parseBeforeCompletion(workOrder['Before Completion'])
  const schedule = (data.Overhaul_Schedule ?? []).find((row) =>
    workOrder['Schedule ID'] && row['Schedule ID'] === workOrder['Schedule ID'])
  // A schedule that was changed after the completion is left as it is.
  const restoreSchedule = before.schedule && schedule?.['Schedule Status'] === 'Completed'
    && schedule['Last Overhaul Date'] === workOrder['Actual Date']
  return {
    updates: {
      Work_Orders: (data.Work_Orders ?? []).map((row) => String(row['Work Order ID'] ?? '').trim() === workOrderId
        ? { ...row, 'Maintenance Status': before.status, 'Actual Date': '', 'Before Completion': '' }
        : row),
      Maintenance_History: history,
      Stock_Transactions: (data.Stock_Transactions ?? []).filter((row) => !issued.includes(row)),
      Inventory: inventory,
      Spare_Motor: spareMotors,
      Overhaul_Schedule: (data.Overhaul_Schedule ?? []).map((row) =>
        restoreSchedule && row === schedule ? { ...row, ...before.schedule } : row),
    },
    error: null,
  }
}

function parseBeforeCompletion(value: unknown): { status: string; schedule: DataRow | null } {
  try {
    const parsed = JSON.parse(String(value ?? '')) as { status?: string; schedule?: DataRow | null }
    return { status: parsed.status || 'Planned', schedule: parsed.schedule ?? null }
  } catch {
    return { status: 'Planned', schedule: null }
  }
}
