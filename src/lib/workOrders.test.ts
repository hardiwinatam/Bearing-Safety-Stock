import { describe, expect, it } from 'vitest'
import { emptyWorkbook } from '../data/sheets'
import { formatBearingList } from './bearingList'
import { calculateSafetyStock } from './safetyStock'
import { completeWorkOrder, motorBearings, undoWorkOrderCompletion } from './workOrders'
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
    expect(result.error).toContain('would make BRG-1 stock negative')
    expect(data.Inventory[0]['Quantity On Hand']).toBe(1)
    expect(data.Spare_Motor[0].Quantity).toBe(2)
    expect(data.Maintenance_History).toHaveLength(0)
  })

  it('blocks completion when linked history already exists to prevent a duplicate stock issue', () => {
    const data = completionData()
    data.Maintenance_History.push({ 'History ID': 'H-1', 'Work Order ID': 'WO-1' })
    const result = completeWorkOrder(data, data.Work_Orders[0] as DataRow, completion)

    expect(result.updates).toBeNull()
    expect(result.error).toContain('already has linked history')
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
  it('puts the bearings, spare motor, reservation, history and schedule back exactly', () => {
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
    expect(undone.updates?.Inventory?.map((row) => [row['Quantity On Hand'], row['Quantity Reserved']])).toEqual([[5, 2], [3, 0]])
    expect(undone.updates?.Spare_Motor?.[0]).toMatchObject({ Quantity: 1, 'Availability Status': 'Available' })
    expect(undone.updates?.Stock_Transactions).toEqual(data.Stock_Transactions)
    expect(undone.updates?.Maintenance_History).toHaveLength(0)
    expect(undone.updates?.Overhaul_Schedule?.[0]).toMatchObject({ 'Schedule Status': 'Planned', 'Last Overhaul Date': '', 'Last Overhaul Year': '2022' })
    expect(undone.updates?.Work_Orders?.[0]).toMatchObject({ 'Maintenance Status': 'In Progress', 'Actual Date': '' })
    const again = { ...completed, ...undone.updates } as typeof data
    expect(completeWorkOrder(again, again.Work_Orders[0], { ...completion, spareMotorQuantity: 1 }).error).toBeNull()
  })

  it('leaves other orders, hand-made transactions and a later changed schedule alone', () => {
    const data = completionData()
    const completed = { ...data, ...completeWorkOrder(data, data.Work_Orders[0], { ...completion, spareMotorId: '' }).updates } as typeof data
    completed.Stock_Transactions = [...completed.Stock_Transactions,
      { 'Transaction ID': 'TXN-261227-ABCD', 'Item Type': 'Bearing', 'Bearing ID': 'BRG-1', 'Transaction Type': 'Stock Out', Quantity: 1, 'Work Order ID': 'WO-1' },
      { 'Transaction ID': 'TXN-WO-11-BRG-1', 'Item Type': 'Bearing', 'Bearing ID': 'BRG-1', 'Transaction Type': 'Stock Out', Quantity: 1, 'Work Order ID': 'WO-11' }]
    completed.Overhaul_Schedule = [{ ...completed.Overhaul_Schedule[0], 'Schedule Status': 'Planned', 'Next Overhaul Date': '2030-01-01' }]
    const { updates } = undoWorkOrderCompletion(completed, completed.Work_Orders[0])
    expect(updates?.Stock_Transactions?.map((row) => row['Transaction ID'])).toEqual(['TXN-261227-ABCD', 'TXN-WO-11-BRG-1'])
    expect(updates?.Overhaul_Schedule).toEqual(completed.Overhaul_Schedule)
    expect(undoWorkOrderCompletion(data, data.Work_Orders[0]).error).toContain('Only a completed')
  })
})
