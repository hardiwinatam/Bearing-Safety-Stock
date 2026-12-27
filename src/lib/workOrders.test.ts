import { describe, expect, it } from 'vitest'
import { emptyWorkbook } from '../data/sheets'
import { formatBearingList } from './bearingList'
import { calculateSafetyStock } from './safetyStock'
import { completeWorkOrder, missingForOrder, motorBearings, syncOrderStock, undoWorkOrderCompletion } from './workOrders'
import type { DataRow } from '../types'

function completionData(): ReturnType<typeof emptyWorkbook> {
  const data = emptyWorkbook()
  data.Equipment_Master = [{ 'Equipment ID': 'EQ-1', 'Equipment Tag': 'M-1', 'Equipment Type': 'Induction Motor' }]
  data.Bearing_Master = [
    { 'Bearing ID': 'BRG-1', 'Bearing Code': '6305' },
    { 'Bearing ID': 'BRG-2', 'Bearing Code': '6204' },
  ]
  data.Bearing_Mapping = [
    { 'Mapping ID': 'MAP-1', 'Equipment ID': 'EQ-1', 'Bearing ID': 'BRG-1', 'Bearing Position': 'Load Side', 'Quantity per Position': 2, 'Identification Status': 'Identified', 'Verification Status': 'Verified' },
    { 'Mapping ID': 'MAP-2', 'Equipment ID': 'EQ-1', 'Bearing ID': 'BRG-2', 'Bearing Position': 'Fan Side', 'Quantity per Position': 1, 'Identification Status': 'Identified', 'Verification Status': 'Verified' },
  ]
  data.Inventory = [
    { 'Inventory ID': 'INV-1', 'Bearing ID': 'BRG-1', 'Quantity On Hand': 5, 'Quantity Reserved': 0, 'Quantity On Order': 0 },
    { 'Inventory ID': 'INV-2', 'Bearing ID': 'BRG-2', 'Quantity On Hand': 3, 'Quantity Reserved': 0, 'Quantity On Order': 0 },
  ]
  data.Work_Orders = [{
    'Work Order ID': 'WO-1',
    'Equipment ID': 'EQ-1',
    'Maintenance Type': 'Overhaul',
    'Maintenance Status': 'Planned',
    'Planned Date': '2027-01-15',
  }]
  data.Overhaul_Schedule = [{
    'Schedule ID': 'OVH-1',
    'Equipment ID': 'EQ-1',
    'Next Overhaul Date': '2027-01-20',
    'Schedule Status': 'Planned',
  }]
  data.Spare_Motor = [{
    'Spare Motor ID': 'SP-1',
    'Motor Tag': 'SM-1',
    'Availability Status': 'Available',
    Quantity: 2,
  }]
  data.Spare_Compatibility = [{
    'Compatibility ID': 'COMP-1',
    'Spare Motor ID': 'SP-1',
    'Equipment ID': 'EQ-1',
    'Approval Status': 'Approved',
    'Operational Suitability': 'Suitable',
    'Voltage Compatible': 'Yes',
    'Frequency Compatible': 'Yes',
    'RPM Compatible': 'Yes',
    'Frame Compatible': 'Yes',
    'Mounting Compatible': 'Yes',
    'Shaft Compatible': 'Yes',
    'Electrical Compatible': 'Yes',
  }]
  return data
}

const completion = {
  actualDate: '2027-01-18',
  maintenanceCategory: 'Daily Planned Maintenance',
  remarks: 'Overhaul complete',
  spareMotorId: 'SP-1',
  spareMotorQuantity: 1,
}

describe('work order completion', () => {
  it('creates linked history and stock-out transactions for mapped bearings and a compatible spare motor', () => {
    const data = completionData()
    const result = completeWorkOrder(data, data.Work_Orders[0] as DataRow, completion)

    expect(result.error).toBeNull()
    expect(result.updates?.Inventory?.map((row) => row['Quantity On Hand'])).toEqual([3, 2])
    expect(result.updates?.Spare_Motor?.[0].Quantity).toBe(1)
    expect(result.updates?.Maintenance_History?.map((row) => row['Bearing Code'])).toEqual(['6204', '6305'])
    expect(result.updates?.Maintenance_History?.every((row) => row['Work Order ID'] === 'WO-1')).toBe(true)
    expect(result.updates?.Stock_Transactions?.map((row) => row['Item Type'])).toEqual(['Bearing', 'Bearing', 'Spare Motor'])
    expect(result.updates?.Work_Orders?.[0]['Maintenance Status']).toBe('Completed')
    expect(result.updates?.Overhaul_Schedule?.[0]['Schedule Status']).toBe('Completed')
  })

  it('does not partially complete a work order when bearing stock is insufficient', () => {
    const data = completionData()
    data.Inventory[0]['Quantity On Hand'] = 1
    const result = completeWorkOrder(data, data.Work_Orders[0] as DataRow, completion)

    expect(result.updates).toBeNull()
    expect(result.error).toContain('Not enough stock: 1 × 6305')
    expect(data.Inventory[0]['Quantity On Hand']).toBe(1)
    expect(data.Spare_Motor[0].Quantity).toBe(2)
    expect(data.Maintenance_History).toHaveLength(0)
  })

  it('blocks completion when linked history already exists to prevent a duplicate stock issue', () => {
    const data = completionData()
    data.Maintenance_History.push({ 'History ID': 'H-1', 'Work Order ID': 'WO-1' })
    const result = completeWorkOrder(data, data.Work_Orders[0] as DataRow, completion)

    expect(result.updates).toBeNull()
    expect(result.error).toContain('already has linked maintenance history')
  })

  it('keeps SDM and Daily completion categories consistent with motor grade', () => {
    const data = completionData()
    data.Equipment_Master[0]['Motor Grade'] = '1A'
    const result = completeWorkOrder(data, data.Work_Orders[0] as DataRow, completion)

    expect(result.updates).toBeNull()
    expect(result.error).toContain('Grade A motors must use the SDM')
  })
})

describe('work order bearing list', () => {
  const plain = { ...completion, spareMotorId: '', spareMotorQuantity: 0 }

  function withThirdBearing(): ReturnType<typeof completionData> {
    const data = completionData()
    data.Bearing_Master.push({ 'Bearing ID': 'BRG 3', 'Bearing Code': '6308 ZZ' })
    data.Inventory.push({ 'Inventory ID': 'INV-3', 'Bearing ID': 'BRG 3', 'Quantity On Hand': 4, 'Quantity Reserved': 0, 'Quantity On Order': 0 })
    return data
  }

  it('issues exactly the edited list: one bearing removed, one added', () => {
    const data = withThirdBearing()
    const order = { ...data.Work_Orders[0], 'Bearing List': formatBearingList([{ bearingId: 'BRG-1', quantity: 1 }, { bearingId: 'BRG 3', quantity: 2 }]) }
    const result = completeWorkOrder(data, order, plain)
    expect(result.error).toBeNull()
    expect(result.updates?.Inventory?.map((row) => row['Quantity On Hand'])).toEqual([4, 3, 2])
    expect(result.updates?.Maintenance_History?.map((row) => [row['Bearing Code'], row['Quantity Replaced']])).toEqual([['6305', 1], ['6308 ZZ', 2]])
    expect(result.updates?.Work_Orders?.[0]['Bearing List']).toBe('BRG-1 x1; BRG 3 x2')
  })

  it('completes an overhaul without bearings and does not count the motor list as used', () => {
    const data = completionData()
    const result = completeWorkOrder(data, { ...data.Work_Orders[0], 'Bearing List': formatBearingList([]) }, plain)
    expect(result.error).toBeNull()
    expect(result.updates?.Stock_Transactions).toHaveLength(0)
    const after = { ...data, ...result.updates } as typeof data
    expect(calculateSafetyStock(after, '95%', new Date(2027, 1, 1)).map((row) => row.totalHistoricalDemand)).toEqual([0, 0])
  })

  it('lets a motor without a clear stock bearing be completed once a bearing is chosen', () => {
    const data = withThirdBearing()
    data.Bearing_Mapping[1]['Bearing ID'] = 'OBS-BRG-0001'
    data.Bearing_Master.push({ 'Bearing ID': 'OBS-BRG-0001', 'Bearing Code': '6308' })
    expect(motorBearings(data, 'EQ-1')).toMatchObject({ items: [{ bearingId: 'BRG-1', quantity: 2 }], unresolved: [{ position: 'Fan Side', label: '6308' }] })
    expect(completeWorkOrder(data, data.Work_Orders[0], plain).error).toContain('Choose the bearings')
    expect(completeWorkOrder(data, { ...data.Work_Orders[0], 'Bearing List': 'BRG-1 x2; BRG 3 x1' }, plain).error).toBeNull()
  })

  it('refuses more than the stock, unknown bearings, and unreadable lists', () => {
    const data = completionData()
    for (const list of ['BRG-1 x6', 'BRG-9 x1', 'two of 6305', 'BRG-1 x0']) {
      expect(completeWorkOrder(data, { ...data.Work_Orders[0], 'Bearing List': list }, plain)).toMatchObject({ updates: null, error: expect.any(String) })
    }
  })

  it('releases the reservation of a bearing that was taken off the list', () => {
    const data = completionData()
    data.Stock_Transactions = [{ 'Transaction ID': 'R1', 'Item Type': 'Bearing', 'Bearing ID': 'BRG-2', 'Transaction Type': 'Reservation', Quantity: 1, 'Work Order ID': 'WO-1' }]
    data.Inventory[1]['Quantity Reserved'] = 1
    const result = completeWorkOrder(data, { ...data.Work_Orders[0], 'Bearing List': 'BRG-1 x2' }, plain)
    expect(result.updates?.Inventory?.map((row) => [row['Quantity On Hand'], row['Quantity Reserved']])).toEqual([[3, 0], [3, 0]])
  })

  it('counts the edited list as planned demand', () => {
    const data = withThirdBearing()
    data.Equipment_Master[0]['Motor Grade'] = 'B'
    data.Work_Orders[0]['Bearing List'] = 'BRG 3 x2'
    const planned = calculateSafetyStock(data, '95%', new Date(2026, 11, 27)).map((row) => [row.bearingId, row.plannedDemand])
    expect(planned).toEqual([['BRG-1', 0], ['BRG-2', 0], ['BRG 3', 2]])
  })
})

describe('undo a completed work order', () => {
  it('puts the spare motor, history and schedule back, and keeps the bearings out while the order is open', () => {
    const data = completionData()
    data.Overhaul_Schedule[0]['Last Overhaul Year'] = '2022'
    data.Work_Orders[0]['Maintenance Status'] = 'In Progress'
    data.Spare_Motor[0].Quantity = 1
    data.Stock_Transactions = [{ 'Transaction ID': 'R1', 'Item Type': 'Bearing', 'Bearing ID': 'BRG-1', 'Transaction Type': 'Reservation', Quantity: 2, 'Work Order ID': 'WO-1' }]
    data.Inventory[0]['Quantity Reserved'] = 2
    const done = completeWorkOrder(data, data.Work_Orders[0], { ...completion, spareMotorQuantity: 1 })
    expect(done.error).toBeNull()
    const completed = { ...data, ...done.updates } as typeof data
    const undone = undoWorkOrderCompletion(completed, completed.Work_Orders[0])
    expect(undone.error).toBeNull()
    expect(undone.updates?.Inventory?.map((row) => [row['Quantity On Hand'], row['Quantity Reserved']])).toEqual([[3, 0], [2, 0]])
    expect(undone.updates?.Spare_Motor?.[0]).toMatchObject({ Quantity: 1, 'Availability Status': 'Available' })
    expect(undone.updates?.Stock_Transactions?.some((row) => row['Item Type'] === 'Spare Motor')).toBe(false)
    expect(undone.updates?.Maintenance_History).toHaveLength(0)
    expect(undone.updates?.Overhaul_Schedule?.[0]).toMatchObject({ 'Schedule Status': 'Planned', 'Last Overhaul Date': '', 'Last Overhaul Year': '2022' })
    expect(undone.updates?.Work_Orders?.[0]).toMatchObject({ 'Maintenance Status': 'In Progress', 'Actual Date': '' })
    const again = { ...completed, ...undone.updates } as typeof data
    const twice = completeWorkOrder(again, again.Work_Orders[0], { ...completion, spareMotorQuantity: 1 })
    expect(twice.error).toBeNull()
    expect(twice.updates?.Inventory?.map((row) => row['Quantity On Hand'])).toEqual([3, 2])
  })

  it('leaves other orders, hand-made transactions and a later changed schedule alone', () => {
    const data = completionData()
    const completed = { ...data, ...completeWorkOrder(data, data.Work_Orders[0], { ...completion, spareMotorId: '' }).updates } as typeof data
    completed.Stock_Transactions = [...completed.Stock_Transactions,
      { 'Transaction ID': 'TXN-261227-ABCD', 'Item Type': 'Bearing', 'Bearing ID': 'BRG-1', 'Transaction Type': 'Stock Out', Quantity: 1, 'Work Order ID': 'WO-1' },
      { 'Transaction ID': 'TXN-WO-11-BRG-1', 'Item Type': 'Bearing', 'Bearing ID': 'BRG-1', 'Transaction Type': 'Stock Out', Quantity: 1, 'Work Order ID': 'WO-11' }]
    completed.Overhaul_Schedule = [{ ...completed.Overhaul_Schedule[0], 'Schedule Status': 'Planned', 'Next Overhaul Date': '2030-01-01' }]
    const { updates } = undoWorkOrderCompletion(completed, completed.Work_Orders[0])
    expect(updates?.Stock_Transactions?.map((row) => row['Transaction ID'])).toEqual(['TXN-WO-1-BRG-2', 'TXN-WO-1-BRG-1', 'TXN-261227-ABCD', 'TXN-WO-11-BRG-1'])
    expect(updates?.Overhaul_Schedule).toEqual(completed.Overhaul_Schedule)
    expect(undoWorkOrderCompletion(data, data.Work_Orders[0]).error).toContain('Only a completed')
  })
})

describe('stock follows a work order', () => {
  type Book = ReturnType<typeof completionData>
  const hand = (data: Book) => data.Inventory.map((row) => row['Quantity On Hand'])

  /** Stores the order the way the page does. */
  function store(data: Book, previous: DataRow | null, next: DataRow | null): { data: Book; short: unknown[] } {
    const result = syncOrderStock(data, previous, next)
    expect(result.error).toBeNull()
    const others = data.Work_Orders.filter((row) => row['Work Order ID'] !== previous?.['Work Order ID'])
    return { data: { ...data, ...result.updates, Work_Orders: next ? [...others, next] : others } as Book, short: result.short }
  }

  it('takes the bearings when the order is saved, follows edits, and does not take them again at completion', () => {
    const start = completionData()
    const order = start.Work_Orders[0]
    const created = store({ ...start, Work_Orders: [] }, null, order).data
    expect(hand(created)).toEqual([3, 2])
    expect(created.Stock_Transactions.map((row) => [row['Transaction Type'], row['Bearing ID'], row.Quantity, row['Work Order ID']]))
      .toEqual([['Stock Out', 'BRG-2', 1, 'WO-1'], ['Stock Out', 'BRG-1', 2, 'WO-1']])
    const edited = { ...order, 'Bearing List': 'BRG-1 x1' }
    const after = store(created, order, edited).data
    expect(hand(after)).toEqual([4, 3])
    expect(after.Stock_Transactions).toHaveLength(1)
    expect(syncOrderStock(after, edited, { ...edited, Remarks: 'x' }).updates).toEqual({})
    const done = completeWorkOrder(after, edited, { ...completion, spareMotorId: '' })
    expect(done.updates?.Inventory?.map((row) => row['Quantity On Hand'])).toEqual([4, 3])
    expect(done.updates?.Stock_Transactions).toHaveLength(1)
    const corrected = completeWorkOrder(after, { ...edited, 'Bearing List': 'BRG-1 x3' }, { ...completion, spareMotorId: '' })
    expect(corrected.updates?.Inventory?.map((row) => row['Quantity On Hand'])).toEqual([2, 3])
  })

  it('puts the bearings back when the order is cancelled or deleted, and takes them again when it is reopened', () => {
    const start = completionData()
    const order = start.Work_Orders[0]
    const created = store(start, null, order).data
    const cancelled = { ...order, 'Maintenance Status': 'Cancelled' }
    const off = store(created, order, cancelled).data
    expect(hand(off)).toEqual([5, 3])
    expect(off.Stock_Transactions).toHaveLength(0)
    expect(hand(store(off, cancelled, order).data)).toEqual([3, 2])
    expect(hand(store(created, order, null).data)).toEqual([5, 3])
  })

  it('moves the bearings along when the order gets another number', () => {
    const start = completionData()
    const created = store(start, null, start.Work_Orders[0]).data
    const renamed = store(created, start.Work_Orders[0], { ...start.Work_Orders[0], 'Work Order ID': '4500123' }).data
    expect(hand(renamed)).toEqual([3, 2])
    expect(new Set(renamed.Stock_Transactions.map((row) => row['Work Order ID']))).toEqual(new Set(['4500123']))
  })

  it('takes what is there when stock is short, and the rest after a Stock In', () => {
    const start = completionData()
    start.Inventory[0]['Quantity On Hand'] = 1
    const order = start.Work_Orders[0]
    const { data, short } = store(start, null, order)
    expect(hand(data)).toEqual([0, 2])
    expect(short).toEqual([{ bearingId: 'BRG-1', quantity: 1 }])
    expect(missingForOrder(data, order)).toEqual(short)
    data.Inventory = data.Inventory.map((row, index) => index ? row : { ...row, 'Quantity On Hand': 4 })
    const later = store(data, order, order)
    expect([hand(later.data), later.short]).toEqual([[3, 2], []])
  })

  it('counts a Stock Out that was entered by hand for the order', () => {
    const start = completionData()
    start.Stock_Transactions = [{ 'Transaction ID': 'TXN-261227-ABCD', 'Item Type': 'Bearing', 'Bearing ID': 'BRG-1', 'Transaction Type': 'Stock Out', Quantity: 2, 'Work Order ID': 'WO-1' }]
    expect(hand(store(start, null, start.Work_Orders[0]).data)).toEqual([5, 2])
  })

  it('takes nothing for an inspection unless bearings are listed, and can complete it', () => {
    const start = completionData()
    const inspection = { ...start.Work_Orders[0], 'Maintenance Type': 'Inspection' }
    expect(hand(store(start, null, inspection).data)).toEqual([5, 3])
    const repair = { ...inspection, 'Maintenance Type': 'Repair', 'Bearing List': 'BRG-2 x1' }
    const created = store({ ...start, Work_Orders: [] }, null, repair).data
    expect(hand(created)).toEqual([5, 2])
    const done = completeWorkOrder(created, repair, { ...completion, spareMotorId: '' })
    expect(done.error).toBeNull()
    expect(done.updates?.Overhaul_Schedule?.[0]['Schedule Status']).toBe('Planned')
    expect(done.updates?.Maintenance_History?.[0]).toMatchObject({ 'Maintenance Type': 'Repair', 'Quantity Replaced': 1 })
  })

  it('does not count a job twice on the buy list once its bearings are out', () => {
    const start = completionData()
    start.Equipment_Master[0]['Motor Grade'] = 'B'
    start.Inventory[0]['Quantity On Hand'] = 1
    const now = new Date(2026, 11, 27)
    const buy = (data: Book) => calculateSafetyStock(data, '95%', now).map((row) => row.netProcurement ?? 0)
    const order = start.Work_Orders[0]
    const planned = buy({ ...start, Work_Orders: [] })
    const created = store({ ...start, Work_Orders: [] }, null, order).data
    expect(planned.some((quantity) => Number(quantity) > 0)).toBe(true)
    expect(buy(created)).toEqual(planned)
  })
})
