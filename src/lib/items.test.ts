import { describe, expect, it } from 'vitest'
import { emptyWorkbook } from '../data/sheets'
import { addBearing, addSpareMotor, bearingItems, searchItems, spareItems } from './items'
import { validateRows } from './validation'

function book() {
  const data = emptyWorkbook()
  data.Bearing_Master = [
    { 'Bearing ID': 'BRG67', 'Bearing Code': '6308 ZZC3 NSK NS7/NTN 5K' },
    { 'Bearing ID': 'BRG68', 'Bearing Code': '6308 ZZCM NSK NS7/NTN 5K' },
    { 'Bearing ID': 'BRG9', 'Bearing Code': 'NU220 CM' },
    { 'Bearing ID': 'OBS-BRG-0262', 'Bearing Code': '6308 ZZ' },
  ]
  data.Inventory = ['BRG67', 'BRG68'].map((id) => ({ 'Inventory ID': `INV-${id}`, 'Bearing ID': id, 'Quantity On Hand': 5, 'Quantity Reserved': 2 }))
  data.Spare_Motor = [
    { 'Spare Motor ID': '1', 'Motor Tag': 'NO TAG', Manufacturer: 'TOSHIBA', Power: 3.7, 'Storage Location': 'CTA-RAK-A4', Quantity: 1 },
    { 'Spare Motor ID': '2', 'Motor Tag': 'NO TAG', Manufacturer: 'LOHER', Power: 30, Quantity: 2 },
  ]
  return data
}

describe('picking items by name', () => {
  it('lists stock bearings by name without labels from the motor data', () => {
    expect(bearingItems(book(), 'stocked').map((item) => [item.name, item.detail])).toEqual([
      ['6308 ZZC3 NSK NS7/NTN 5K', '3 free in stock'], ['6308 ZZCM NSK NS7/NTN 5K', '3 free in stock'],
    ])
    expect(bearingItems(book(), 'catalog')).toHaveLength(3)
    expect(bearingItems(book(), 'all')).toHaveLength(4)
  })

  it('searches whatever the spaces, capitals and word order', () => {
    const ids = (query: string) => searchItems(bearingItems(book(), 'all'), query).map((item) => item.id)
    expect(ids('6308zz c3')).toEqual(['BRG67'])
    expect(ids('nsk cm')).toEqual(['BRG68'])
    expect(ids('nu 220')).toEqual(['BRG9'])
    expect(ids('22330')).toEqual([])
  })

  it('tells spare motors with the same tag apart', () => {
    const items = spareItems(book())
    expect(items.map((item) => item.detail)).toEqual(['TOSHIBA · 3.7 kW · CTA-RAK-A4 · 1 in stock', 'LOHER · 30 kW · 2 in stock'])
    expect(searchItems(items, 'loher').map((item) => item.id)).toEqual(['2'])
  })

  it('adds a new bearing with its stock record, and refuses one that exists', () => {
    const data = book()
    const result = addBearing(data, { name: ' 22330 C3 ', quantity: 4, location: 'W/H-1' })
    const after = { ...data, ...result.updates } as typeof data
    expect(bearingItems(after, 'stocked').find((item) => item.id === result.id)).toMatchObject({ name: '22330 C3', free: 4 })
    expect(validateRows('Bearing_Master', after.Bearing_Master, after)).toBeNull()
    expect(validateRows('Inventory', after.Inventory, after)).toBeNull()
    expect(addBearing(data, { name: 'nu 220-cm', quantity: 0, location: '' }).error).toContain('already exists')
    expect(addBearing(data, { name: '6308 ZZ', quantity: 0, location: '' }).error).toContain('fuller name')
    expect(addBearing(data, { name: '22330', quantity: 1.5, location: '' }).error).toContain('whole number')
    expect(addBearing(data, { name: '22330', quantity: 0, location: '' }, false).updates).not.toHaveProperty('Inventory')
  })

  it('adds a new spare motor', () => {
    const data = book()
    const result = addSpareMotor(data, { name: 'G-900', quantity: 1, location: '' })
    expect(result.updates?.Spare_Motor?.at(-1)).toMatchObject({ 'Spare Motor ID': result.id, 'Motor Tag': 'G-900', Quantity: 1, 'Availability Status': 'Available' })
    expect(addSpareMotor(data, { name: ' ', quantity: 1, location: '' }).error).toBe('Enter a name.')
  })
})
