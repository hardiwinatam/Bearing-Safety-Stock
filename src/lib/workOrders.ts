import { formatBearingList, parseBearingList } from './bearingList'
import { isInductionMotor, overhaulClassFromMotorGrade } from './equipment'
import { reconcileStockTransaction } from './inventory'
import { findScheduleForOrder, reservedForOrder } from './safetyStock'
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
  for (const mapping of data.Bearing_Mapping ?? []) {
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
  if (!items.length) return { items, error: 'No mapped bearing stock was found for this motor. Add a bearing mapping before completing the overhaul.' }
  const inventoryIds = new Set((data.Inventory ?? []).map((row) => String(row['Bearing ID'] ?? '').trim()))
  const missingInventory = items.find((item) => !inventoryIds.has(item.bearingId))
  if (missingInventory) {
    return { items: [], error: `No inventory record is linked to bearing ${missingInventory.bearingCode}. Add its inventory record first.` }
  }
  return { items, error: null }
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
  const maintenanceType = String(workOrder['Maintenance Type'] ?? '').toLowerCase()
  const status = String(workOrder['Maintenance Status'] ?? '').toLowerCase()
  const equipment = (data.Equipment_Master ?? []).find((row) => String(row['Equipment ID'] ?? '') === equipmentId)
  if (!workOrderId) return { updates: null, error: 'Work Order ID is required.' }
  if (!maintenanceType.includes('overhaul')) return { updates: null, error: 'Only overhaul work orders can issue mapped overhaul bearings automatically.' }
  if (['completed', 'cancelled'].includes(status)) return { updates: null, error: 'This work order is already completed or cancelled.' }
  if ((data.Maintenance_History ?? []).some((row) => String(row['Work Order ID'] ?? '').trim() === workOrderId)
    || (data.Stock_Transactions ?? []).some((row) => String(row['Work Order ID'] ?? '').trim() === workOrderId
      && !['Reservation', 'Release Reservation'].includes(String(row['Transaction Type'] ?? '')))) {
    return { updates: null, error: `Work order ${workOrderId} already has linked history or stock transactions. Review those records before processing it again.` }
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
  const existingTransactionIds = new Set((data.Stock_Transactions ?? []).map((row) => String(row['Transaction ID'] ?? '')))
  // Every reservation for this order is released, also for a bearing that was taken off its list.
  const reservedIds = new Set((data.Stock_Transactions ?? [])
    .filter((row) => String(row['Work Order ID'] ?? '').trim() === workOrderId)
    .map((row) => String(row['Bearing ID'] ?? '').trim()).filter(Boolean))
  const releases: DataRow[] = [...reservedIds].flatMap((bearingId) => {
    const reserved = reservedForOrder(data.Stock_Transactions ?? [], workOrderId, bearingId)
    return reserved > 0 ? [{
      'Transaction ID': uniqueId('TXN', `${workOrderId}-${bearingId}-release`, existingTransactionIds),
      'Item Type': 'Bearing',
      'Bearing ID': bearingId,
      'Spare Motor ID': '',
      'Transaction Type': 'Release Reservation',
      Quantity: reserved,
      'Work Order ID': workOrderId,
      'Transaction Date': completion.actualDate,
      'Storage Location': '',
      'Authorized By': '',
      Remarks: `Reservation closed by work order ${workOrderId}.`,
    }] : []
  })
  const transactions: DataRow[] = releases.concat(demand.items.map((item) => ({
    'Transaction ID': uniqueId('TXN', `${workOrderId}-${item.bearingId}`, existingTransactionIds),
    'Item Type': 'Bearing',
    'Bearing ID': item.bearingId,
    'Spare Motor ID': '',
    'Transaction Type': 'Stock Out',
    Quantity: item.quantity,
    'Work Order ID': workOrderId,
    'Transaction Date': completion.actualDate,
    'Storage Location': String((data.Inventory ?? []).find((row) => String(row['Bearing ID'] ?? '') === item.bearingId)?.['Storage Location'] ?? ''),
    'Authorized By': '',
    Remarks: `Bearing issued for ${String(workOrder['Maintenance Type'] ?? 'overhaul')} on ${String(equipment?.['Equipment Tag'] || equipmentId)}.`,
  })))
  if (spareMotor) {
    transactions.push({
      'Transaction ID': uniqueId('TXN', `${workOrderId}-${completion.spareMotorId}`, existingTransactionIds),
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
    })
  }

  let inventory = data.Inventory ?? []
  let spareMotors = data.Spare_Motor ?? []
  for (const transaction of transactions) {
    const reconciliation = reconcileStockTransaction(inventory, null, transaction, spareMotors)
    if (reconciliation.error) {
      return {
        updates: null,
        error: reconciliation.error.startsWith('Reservation for')
          ? `${reconciliation.error} Some of this stock is reserved for other work. Release that reservation, or enter this Work Order ID on it.`
          : reconciliation.error,
      }
    }
    inventory = reconciliation.inventory
    spareMotors = reconciliation.spareMotors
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
      Stock_Transactions: [...(data.Stock_Transactions ?? []), ...transactions],
      Inventory: inventory,
      Spare_Motor: spareMotors,
      Overhaul_Schedule: schedules,
    },
    error: null,
  }
}

/**
 * Puts a completed work order back to how it was: its bearings and spare motor return to stock, and its
 * history, stock transactions and schedule completion are removed. The bearing list stays on the order.
 */
export function undoWorkOrderCompletion(data: WorkbookData, workOrder: DataRow): WorkOrderCompletionResult {
  const workOrderId = String(workOrder['Work Order ID'] ?? '').trim()
  if (!workOrderId || String(workOrder['Maintenance Status'] ?? '').toLowerCase() !== 'completed') {
    return { updates: null, error: 'Only a completed work order can be undone.' }
  }
  // Records that someone linked to the order by hand have another kind of ID and stay.
  const prefix = transactionPrefix(workOrderId)
  const issued = (data.Stock_Transactions ?? []).filter((row) => String(row['Work Order ID'] ?? '').trim() === workOrderId
    && String(row['Transaction ID'] ?? '').startsWith(prefix))
  let inventory = data.Inventory ?? []
  let spareMotors = data.Spare_Motor ?? []
  // Newest first: the stock must be back before its reservation can be restored.
  for (const transaction of [...issued].reverse()) {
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
