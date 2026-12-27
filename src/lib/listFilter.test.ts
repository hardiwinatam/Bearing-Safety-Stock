import { describe, expect, it } from 'vitest'
import { emptyWorkbook } from '../data/sheets'
import type { DataRow, WorkbookData } from '../types'
import { areaFinder } from './areas'
import { filterList } from './listFilter'
import { classFinder } from './overhaulClasses'

const data: WorkbookData = {
  ...emptyWorkbook(),
  Equipment_Master: [
    { 'Equipment ID': 'E1', 'Equipment Type': 'Induction Motor', 'Motor Grade': '2A', 'Location / Plant Area': 'PTA-1' },
    { 'Equipment ID': 'E2', 'Equipment Type': 'Induction Motor', 'Motor Grade': 'B', 'Location / Plant Area': 'PTA-1' },
    { 'Equipment ID': 'E3', 'Equipment Type': 'Induction Motor', 'Motor Grade': '', 'Location / Plant Area': 'PTA-2' },
    { 'Equipment ID': 'E4', 'Equipment Type': 'Induction Motor', 'Motor Grade': '-', 'Location / Plant Area': 'PTA-2' },
  ],
  Overhaul_Schedule: [
    { 'Schedule ID': 'S1', 'Equipment ID': 'E3', 'Overhaul Class': 'Daily' },
    { 'Schedule ID': 'S2', 'Equipment ID': 'E4', 'Overhaul Class': 'SDM/Daily' },
  ],
  Work_Orders: [{ 'Work Order ID': 'W1', 'Equipment ID': 'E1', 'Maintenance Category': 'Daily Unplanned Maintenance' }],
}
const motors = data.Equipment_Master
const filter = (area: string, overhaulClass: string, found: DataRow[] = motors) => filterList({
  all: motors, found, areasOf: areaFinder(data, 'Equipment_Master'), classesOf: classFinder(data, 'Equipment_Master'), area, overhaulClass,
})

describe('area and Daily/SDM filters', () => {
  it('reads the class from the grade, then the tracker, and keeps unclear motors under grade review', () => {
    expect(motors.map((row) => classFinder(data, 'Equipment_Master')?.(row))).toEqual([['sdm'], ['daily'], ['daily'], ['grade-review']])
  })

  it('uses the category of the work for work orders and their stock transactions', () => {
    expect(classFinder(data, 'Work_Orders')?.(data.Work_Orders[0])).toEqual(['daily'])
    expect(classFinder(data, 'Stock_Transactions')?.({ 'Work Order ID': 'W1', 'Bearing ID': 'B1' })).toEqual(['daily'])
    expect(classFinder(data, 'Stock_Transactions')?.({ 'Bearing ID': 'B1' })).toEqual(['none'])
    expect(classFinder(data, 'Spare_Motor')).toBeNull()
  })

  it('combines both, with the numbers of each following the other', () => {
    const result = filter('PTA-1', 'daily')
    expect(result.shown.map((row) => row['Equipment ID'])).toEqual(['E2'])
    expect(result.areaOptions).toEqual([{ area: 'PTA-1', count: 1 }, { area: 'PTA-2', count: 1 }])
    expect(result.classOptions).toEqual([{ value: 'daily', count: 1 }, { value: 'sdm', count: 1 }, { value: 'grade-review', count: 0 }])
    expect([result.areaTotal, result.classTotal]).toEqual([2, 2])
  })

  it('counts a remembered choice that is gone as all', () => {
    expect(filter('CTA-9', 'none')).toMatchObject({ area: 'all', overhaulClass: 'all', shown: motors })
  })
})
