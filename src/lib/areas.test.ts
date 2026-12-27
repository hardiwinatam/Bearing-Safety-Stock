import { describe, expect, it } from 'vitest'
import { emptyWorkbook } from '../data/sheets'
import { allAreas, areaFinder, areaName, countAreas, inArea, noArea } from './areas'

const data = {
  ...emptyWorkbook(),
  Equipment_Master: [
    { 'Equipment ID': 'A', 'Equipment Type': 'Induction Motor', 'Location / Plant Area': 'PTA-1' },
    { 'Equipment ID': 'B', 'Equipment Type': 'Induction Motor', 'Location / Plant Area': 'pta 2 ' },
    { 'Equipment ID': 'C', 'Equipment Type': 'Induction Motor', 'Location / Plant Area': '' },
  ],
  Bearing_Mapping: ['A', 'B', 'A'].map((id) => ({ 'Equipment ID': id, 'Bearing ID': 'BRG1', 'Quantity per Position': 1 })),
  Overhaul_Schedule: [{ 'Equipment ID': 'A', 'Source Equipment Tag': 'G-1', 'Source Area': 'CTA-1' }, { 'Equipment ID': '', 'Source Equipment Tag': 'G-9', 'Source Area': 'UTT-1' }],
}

describe('areas', () => {
  it('joins spellings only when they are surely the same', () => {
    expect(['PTA-1', 'pta 1', 'PTA1', ' PTA-01 '].map(areaName)).toEqual(['PTA-1', 'PTA-1', 'PTA-1', 'PTA-1'])
    expect(['UTT', 'UTT-1', ''].map(areaName)).toEqual(['UTT', 'UTT-1', ''])
  })

  it('finds the area of a record through its motor, the tracker or the motors that use a bearing', () => {
    expect(areaFinder(data, 'Work_Orders')?.({ 'Equipment ID': 'B' })).toEqual(['PTA-2'])
    expect(areaFinder(data, 'Maintenance_History')?.({ 'Equipment ID': '', 'Source Equipment Tag': 'G-9' })).toEqual(['UTT-1'])
    expect(areaFinder(data, 'Overhaul_Schedule')?.(data.Overhaul_Schedule[0])).toEqual(['CTA-1'])
    expect(areaFinder(data, 'Inventory')?.({ 'Bearing ID': 'BRG1' })).toEqual(['PTA-1', 'PTA-2'])
    expect(areaFinder(data, 'Inventory')?.({ 'Bearing ID': 'BRG2' })).toEqual([])
    expect(areaFinder(data, 'Spare_Motor')).toBeNull()
  })

  it('counts and filters, with the records without an area last', () => {
    expect(countAreas([['PTA-2', 'PTA-1'], ['PTA-1'], []], [['PTA-1'], ['PTA-10'], ['PTA-2'], []]))
      .toEqual([{ area: 'PTA-1', count: 2 }, { area: 'PTA-2', count: 1 }, { area: 'PTA-10', count: 0 }, { area: noArea, count: 1 }])
    expect([allAreas, 'PTA-1', 'PTA-2', noArea].map((filter) => inArea(['PTA-1'], filter))).toEqual([true, true, false, false])
    expect(inArea([], noArea)).toBe(true)
  })
})
