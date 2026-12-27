import { describe, expect, it } from 'vitest'
import { emptyWorkbook } from '../data/sheets'
import type { WorkbookData } from '../types'
import { deriveKey, lockData, openData, packWorkbook, unpackWorkbook } from './builtInData'

const data: WorkbookData = {
  ...emptyWorkbook(),
  Bearing_Master: [
    { 'Bearing ID': 'BRG1', 'Bearing Code': '6312 ZZ µ' },
    { 'Bearing ID': 'BRG2', 'Bearing Code': '6205', MOQ: 0 },
  ],
}

describe('built-in data', () => {
  it('keeps every value when packed and unpacked', () => {
    expect(unpackWorkbook(packWorkbook(data)).Bearing_Master).toEqual([
      { 'Bearing ID': 'BRG1', 'Bearing Code': '6312 ZZ µ', MOQ: '' },
      { 'Bearing ID': 'BRG2', 'Bearing Code': '6205', MOQ: 0 },
    ])
    expect(unpackWorkbook(packWorkbook(emptyWorkbook()))).toEqual(emptyWorkbook())
  })

  it('opens only with the right password and hides the content', async () => {
    const locked = await lockData({ name: 'Company file', data }, 'right password', '2026-12-27T00:00:00.000Z')
    expect(JSON.stringify(locked)).not.toMatch(/6312|Company file/)
    const opened = await openData(locked, await deriveKey(' right password ', locked.salt, locked.iterations))
    expect(opened?.name).toBe('Company file')
    expect(opened?.data.Bearing_Master).toHaveLength(2)
    expect(await openData(locked, await deriveKey('wrong password', locked.salt, locked.iterations))).toBeNull()
  })

  it('lets an unlocked device open the next data without the password, until the password changes', async () => {
    const first = await lockData({ name: 'A', data }, 'team password', '2026-12-27T00:00:00.000Z')
    const key = await deriveKey('team password', first.salt, first.iterations)
    const next = await lockData({ name: 'B', data }, 'team password', '2027-01-10T00:00:00.000Z', first.salt)
    expect((await openData(next, key))?.name).toBe('B')
    const changed = await lockData({ name: 'C', data }, 'new password', '2027-01-11T00:00:00.000Z')
    expect(await openData(changed, key)).toBeNull()
  })
})
