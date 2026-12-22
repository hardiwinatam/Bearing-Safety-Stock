import { describe, expect, it } from 'vitest'
import { emptyWorkbook } from '../data/sheets'
import { completeWorkOrder } from './workOrders'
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
