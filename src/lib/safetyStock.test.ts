import { describe, expect, it } from 'vitest'
import { emptyWorkbook } from '../data/sheets'
import { calculateSafetyStock, getBearingPurchaseAlerts } from './safetyStock'

describe('safety stock analysis', () => {
  it('separates planned demand, avoids duplicate work orders, and calculates statistical stock', () => {
    const data = emptyWorkbook()
    data.Bearing_Master = [{ 'Bearing ID': 'BRG-1', 'Bearing Code': 'TEST-1', 'Lead Time': 30 }]
    data.Inventory = [{ 'Inventory ID': 'INV-1', 'Bearing ID': 'BRG-1', 'Quantity On Hand': 1, 'Quantity Reserved': 0, 'Quantity On Order': 0 }]
    data.Maintenance_History = Array.from({ length: 12 }, (_, index) => ({
      'History ID': `H-${index}`,
      'Work Order ID': index === 0 ? 'WO-DUPLICATED' : `WO-${index}`,
      'Bearing Code': 'TEST-1',
      'Maintenance Date': `2026-${String(index + 1).padStart(2, '0')}-15`,
      'Maintenance Category': ['Shutdown Maintenance (SDM)', 'Daily Planned Maintenance', 'Daily Unplanned Maintenance'][index % 3],
      'Quantity Replaced': index % 2 + 1,
    }))
    data.Work_Orders = [
      { 'Work Order ID': 'WO-DUPLICATED', 'Required Bearing': 'TEST-1', 'Required Quantity': 9, 'Maintenance Status': 'Planned' },
      { 'Work Order ID': 'WO-FUTURE', 'Required Bearing': 'TEST-1', 'Required Quantity': 3, 'Maintenance Status': 'Planned' },
    ]

    const result = calculateSafetyStock(data, '95%', new Date('2026-12-21T12:00:00'))[0]
    expect(result.historyEvents).toBe(12)
    expect(result.totalHistoricalDemand).toBe(18)
    expect(result.shutdownDemand + result.dailyPlannedDemand + result.dailyUnplannedDemand).toBe(18)
    expect(result.plannedDemand).toBe(3)
    expect(result.safetyStock).not.toBeNull()
    expect(result.reorderPoint).toBeGreaterThan(0)
    expect(result.netProcurement).toBeGreaterThan(0)
  })

  it('flags sparse and missing demand history for manual review', () => {
    const data = emptyWorkbook()
    data.Bearing_Master = [{ 'Bearing ID': 'BRG-1', 'Bearing Code': '6305-2Z' }]
    data.Inventory = [{ 'Inventory ID': 'INV-1', 'Bearing ID': 'BRG-1', 'Safety Stock': 4 }]
    const twoEvents = [
      { 'History ID': 'H-1', 'Bearing Code': '6305-2Z', 'Maintenance Date': '2026-02-01', 'Quantity Replaced': 1 },
      { 'History ID': 'H-2', 'Bearing Code': '6305-2Z', 'Maintenance Date': '2026-03-01', 'Quantity Replaced': 1 },
    ]
    data.Maintenance_History = twoEvents
    const sparse = calculateSafetyStock(data, '95%', new Date('2026-12-21T12:00:00'))[0]
    expect(sparse.safetyStock).toBeNull()
    expect(sparse.sourceSafetyStock).toBe(4)
    expect(sparse.method).toContain('manual review')

    data.Maintenance_History = []
    const missing = calculateSafetyStock(data, '95%', new Date('2026-12-21T12:00:00'))[0]
    expect(missing.safetyStock).toBeNull()
    expect(missing.note).toContain('not treated as zero')
  })

  it('creates procurement alerts only for bearings below their stocking target', () => {
    const data = emptyWorkbook()
    data.Bearing_Master = [
      { 'Bearing ID': 'BRG-LOW', 'Bearing Code': '6312 C3' },
      { 'Bearing ID': 'BRG-OK', 'Bearing Code': '6311 C3' },
    ]
    data.Inventory = [
      { 'Inventory ID': 'INV-LOW', 'Bearing ID': 'BRG-LOW', 'Quantity On Hand': 0, 'Safety Stock': 2 },
      { 'Inventory ID': 'INV-OK', 'Bearing ID': 'BRG-OK', 'Quantity On Hand': 5, 'Safety Stock': 2 },
    ]

    const alerts = getBearingPurchaseAlerts(calculateSafetyStock(data, '95%', new Date('2026-12-21T12:00:00')))
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toMatchObject({
      bearingCode: '6312 C3',
      alertStatus: 'stockout',
      netProcurement: 2,
    })
  })

  it('derives upcoming induction-motor bearing demand from DE and NDE specifications', () => {
    const data = emptyWorkbook()
    data.Bearing_Master = [
      { 'Bearing ID': 'BRG-DE', 'Bearing Code': '6312 C3' },
      { 'Bearing ID': 'BRG-NDE', 'Bearing Code': '6311 C3' },
    ]
    data.Equipment_Master = [{ 'Equipment ID': 'EQ-001', 'Equipment Type': 'Induction Motor' }]
    data.Bearing_Mapping = [
      { 'Mapping ID': 'MAP-DE', 'Equipment ID': 'EQ-001', 'Bearing ID': 'BRG-DE', 'Bearing Position': 'DE', 'Quantity per Position': 1, 'Identification Status': 'Identified', 'Verification Status': 'Verified' },
      { 'Mapping ID': 'MAP-NDE', 'Equipment ID': 'EQ-001', 'Bearing ID': 'BRG-NDE', 'Bearing Position': 'NDE', 'Quantity per Position': 1, 'Identification Status': 'Identified', 'Verification Status': 'Verified' },
    ]
    data.Overhaul_Schedule = [{
      'Schedule ID': 'OVH-1',
      'Equipment ID': 'EQ-001',
      'Overhaul Class': 'Daily',
      'Next Overhaul Date': '2027-01-15',
      'Schedule Status': 'Planned',
    }]

    const results = calculateSafetyStock(data, '95%', new Date('2026-12-21T12:00:00'))
    expect(results.find((item) => item.bearingCode === '6312 C3')?.plannedDemand).toBe(1)
    expect(results.find((item) => item.bearingCode === '6311 C3')?.plannedDemand).toBe(1)
  })

  it('excludes schedules needing Motor Grade review from committed demand', () => {
    const data = emptyWorkbook()
    data.Bearing_Master = [{ 'Bearing ID': 'BRG-1', 'Bearing Code': '6312 C3' }]
    data.Equipment_Master = [{ 'Equipment ID': 'EQ-1', 'Equipment Type': 'Induction Motor' }]
    data.Bearing_Mapping = [{
      'Mapping ID': 'MAP-1',
      'Equipment ID': 'EQ-1',
      'Bearing ID': 'BRG-1',
      'Bearing Position': 'Load Side',
      'Quantity per Position': 2,
      'Identification Status': 'Identified',
      'Verification Status': 'Verified',
    }]
    data.Overhaul_Schedule = [{
      'Schedule ID': 'OVH-1',
      'Equipment ID': 'EQ-1',
      'Overhaul Class': 'Grade review',
      'Next Overhaul Year': '2027',
      'Schedule Status': 'Planned',
    }]

    const result = calculateSafetyStock(data, '95%', new Date('2026-12-21T12:00:00'))[0]
    expect(result.plannedDemand).toBe(0)
    expect(result.unclassifiedScheduledDemand).toBe(2)
  })

  it('forecasts induction motor mappings once while excluding Cyclo and Biere equipment', () => {
    const data = emptyWorkbook()
    data.Bearing_Master = [
      { 'Bearing ID': 'BRG-1', 'Bearing Code': '6305-2Z' },
      { 'Bearing ID': 'BRG-2', 'Bearing Code': '22212-E' },
    ]
    data.Equipment_Master = [
      { 'Equipment ID': 'EQ-001', 'Equipment Type': 'Induction Motor' },
      { 'Equipment ID': 'EQ-002', 'Equipment Type': 'Cyclo' },
      { 'Equipment ID': 'EQ-003', 'Equipment Type': 'Biere' },
    ]
    data.Bearing_Mapping = [
      {
        'Mapping ID': 'MAP-1',
        'Equipment ID': 'EQ-001',
        'Bearing ID': 'BRG-1',
        'Bearing Position': 'DE',
        'Quantity per Position': 2,
        'Identification Status': 'Identified',
        'Verification Status': 'Verified',
      },
      {
        'Mapping ID': 'MAP-2',
        'Equipment ID': 'EQ-003',
        'Bearing ID': 'BRG-2',
        'Bearing Position': 'DE',
        'Quantity per Position': 1,
        'Identification Status': 'Identified',
        'Verification Status': 'Verified',
      },
    ]
    data.Work_Orders = [{
      'Work Order ID': 'WO-MOTOR-OVH',
      'Equipment ID': 'EQ-001',
      'Maintenance Type': 'Overhaul',
      'Maintenance Status': 'Planned',
      'Planned Date': '2027-11-12',
      'Required Bearing': '6305-2Z',
      'Required Quantity': 2,
    }]
    data.Overhaul_Schedule.push({
      'Schedule ID': 'OVH-GEAR-TEST',
      'Equipment ID': 'EQ-002',
      'Overhaul Class': 'Daily',
      'Next Overhaul Date': '2027-01-12',
      'Schedule Status': 'Planned',
    })
    data.Overhaul_Schedule.push({
      'Schedule ID': 'OVH-BIERE-TEST',
      'Equipment ID': 'EQ-003',
      'Overhaul Class': 'Daily',
      'Next Overhaul Date': '2027-01-12',
      'Schedule Status': 'Planned',
    })

    const results = calculateSafetyStock(data, '95%', new Date('2026-12-21T12:00:00'))
    expect(results.find((item) => item.bearingCode === '6305-2Z')?.plannedDemand).toBe(2)
    expect(results.find((item) => item.bearingCode === '22212-E')?.plannedDemand).toBe(0)
  })

  it('derives annual bearing demand from overhaul history and keeps SDM conditional without a shutdown', () => {
    const data = emptyWorkbook()
    data.Bearing_Master = [{ 'Bearing ID': 'BRG-1', 'Bearing Code': '6312 C3' }]
    data.Inventory = [{
      'Inventory ID': 'INV-1',
      'Bearing ID': 'BRG-1',
      'Quantity On Hand': 0,
      'Quantity Reserved': 0,
      'Quantity On Order': 0,
      'Safety Stock': 2,
    }]
    data.Equipment_Master = [
      { 'Equipment ID': 'EQ-DAILY', 'Equipment Type': 'Induction Motor' },
      { 'Equipment ID': 'EQ-SDM', 'Equipment Type': 'Induction Motor' },
      { 'Equipment ID': 'EQ-CYCLO', 'Equipment Type': 'Cyclo' },
    ]
    data.Bearing_Mapping = [
      { 'Mapping ID': 'MAP-DAILY', 'Equipment ID': 'EQ-DAILY', 'Bearing ID': 'BRG-1', 'Bearing Position': 'Load Side', 'Quantity per Position': 1, 'Identification Status': 'Identified', 'Verification Status': 'Pending' },
      { 'Mapping ID': 'MAP-SDM', 'Equipment ID': 'EQ-SDM', 'Bearing ID': 'BRG-1', 'Bearing Position': 'Fan Side', 'Quantity per Position': 2, 'Identification Status': 'Identified', 'Verification Status': 'Pending' },
      { 'Mapping ID': 'MAP-CYCLO', 'Equipment ID': 'EQ-CYCLO', 'Bearing ID': 'BRG-1', 'Bearing Position': 'Load Side', 'Quantity per Position': 10, 'Identification Status': 'Identified', 'Verification Status': 'Verified' },
    ]
    data.Maintenance_History = [
      { 'History ID': 'H-2024', 'Equipment ID': 'EQ-DAILY', 'Maintenance Type': 'Overhaul', 'Maintenance Category': 'Daily Planned Maintenance', 'Maintenance Year': '2024' },
      { 'History ID': 'H-2025', 'Equipment ID': 'EQ-DAILY', 'Maintenance Type': 'Overhaul', 'Maintenance Category': 'Daily Planned Maintenance', 'Maintenance Year': '2025' },
      { 'History ID': 'H-SDM', 'Equipment ID': 'EQ-SDM', 'Maintenance Type': 'Overhaul', 'Maintenance Category': 'Shutdown Maintenance (SDM)', 'Maintenance Year': '2025' },
      { 'History ID': 'H-CYCLO', 'Equipment ID': 'EQ-CYCLO', 'Maintenance Type': 'Overhaul', 'Maintenance Category': 'Shutdown Maintenance (SDM)', 'Maintenance Year': '2025' },
    ]
    data.Overhaul_Schedule = [
      { 'Schedule ID': 'OVH-DAILY', 'Equipment ID': 'EQ-DAILY', 'Overhaul Class': 'Daily', 'Next Overhaul Year': '2027', 'Schedule Status': 'Planned' },
      { 'Schedule ID': 'OVH-SDM', 'Equipment ID': 'EQ-SDM', 'Overhaul Class': 'SDM', 'Next Overhaul Year': '2027', 'Schedule Status': 'Planned' },
      { 'Schedule ID': 'OVH-CYCLO', 'Equipment ID': 'EQ-CYCLO', 'Overhaul Class': 'Daily', 'Next Overhaul Year': '2027', 'Schedule Status': 'Planned' },
    ]

    const result = calculateSafetyStock(data, '95%', new Date('2026-12-21T12:00:00'))[0]
    expect(result.historyEvents).toBe(3)
    expect(result.totalHistoricalDemand).toBe(4)
    expect(result.historyYearsTracked).toBe(2)
    expect(result.scheduledDailyDemand).toBe(1)
    expect(result.scheduledShutdownDemand).toBe(0)
    expect(result.conditionalShutdownDemand).toBe(2)
    expect(result.unclassifiedScheduledDemand).toBe(0)
    expect(result.plannedDemand).toBe(1)
    expect(result.safetyStock).toBe(3)
    expect(result.stockingTarget).toBe(4)
    expect(result.netProcurement).toBe(4)

    data.Overhaul_Schedule[1]['Planned Shutdown'] = '2027'
    const shutdownPlanned = calculateSafetyStock(data, '95%', new Date('2026-12-21T12:00:00'))[0]
    expect(shutdownPlanned.scheduledShutdownDemand).toBe(2)
    expect(shutdownPlanned.conditionalShutdownDemand).toBe(0)
    expect(shutdownPlanned.plannedDemand).toBe(3)
    expect(shutdownPlanned.stockingTarget).toBe(6)
  })

  it('uses mapped bearing quantities as demand for an open overhaul work order', () => {
    const data = emptyWorkbook()
    data.Bearing_Master = [{ 'Bearing ID': 'BRG-1', 'Bearing Code': '6305' }]
    data.Equipment_Master = [{ 'Equipment ID': 'EQ-1', 'Equipment Type': 'Induction Motor' }]
    data.Bearing_Mapping = [{
      'Mapping ID': 'MAP-1',
      'Equipment ID': 'EQ-1',
      'Bearing ID': 'BRG-1',
      'Bearing Position': 'Load Side',
      'Quantity per Position': 2,
      'Identification Status': 'Identified',
      'Verification Status': 'Verified',
    }]
    data.Work_Orders = [{
      'Work Order ID': 'WO-1',
      'Equipment ID': 'EQ-1',
      'Maintenance Type': 'Overhaul',
      'Maintenance Status': 'Planned',
      'Planned Date': '2027-01-15',
    }]

    const result = calculateSafetyStock(data, '95%', new Date('2026-12-21T12:00:00'))[0]
    expect(result.plannedDemand).toBe(2)
  })

  it('deduplicates work orders only when their schedule date or year matches', () => {
    const data = emptyWorkbook()
    data.Bearing_Master = [{ 'Bearing ID': 'BRG-1', 'Bearing Code': '6305-2Z' }]
    data.Equipment_Master = [{ 'Equipment ID': 'EQ-1', 'Equipment Type': 'Induction Motor' }]
    data.Bearing_Mapping = [{
      'Mapping ID': 'MAP-1',
      'Equipment ID': 'EQ-1',
      'Bearing ID': 'BRG-1',
      'Bearing Position': 'Load Side',
      'Quantity per Position': 1,
      'Identification Status': 'Identified',
      'Verification Status': 'Verified',
    }]
    data.Work_Orders = [{
      'Work Order ID': 'WO-1',
      'Equipment ID': 'EQ-1',
      'Maintenance Type': 'Overhaul',
      'Maintenance Status': 'Planned',
      'Planned Date': '2027-12-10',
      'Required Bearing': '6305-2Z',
      'Required Quantity': 2,
    }]
    data.Overhaul_Schedule = [{
      'Schedule ID': 'OVH-1',
      'Equipment ID': 'EQ-1',
      'Overhaul Class': 'Daily',
      'Next Overhaul Date': '2027-01-15',
      'Schedule Status': 'Planned',
    }]

    const dateMatched = calculateSafetyStock(data, '95%', new Date('2026-12-21T12:00:00'))[0]
    expect(dateMatched.plannedDemand).toBe(3)

    data.Overhaul_Schedule[0]['Next Overhaul Date'] = ''
    data.Overhaul_Schedule[0]['Next Overhaul Year'] = '2027'
    const yearMatched = calculateSafetyStock(data, '95%', new Date('2026-12-21T12:00:00'))[0]
    expect(yearMatched.plannedDemand).toBe(2)
  })
})
