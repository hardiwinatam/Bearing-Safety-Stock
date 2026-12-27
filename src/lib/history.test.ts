import { describe, expect, it } from 'vitest'
import { newestFirst, olderTrackerRows } from './history'
import type { DataRow } from '../types'

const rows: DataRow[] = [
  { 'History ID': 'T05', 'Maintenance Year': '2005', 'History Source': 'Yearly Tracker' },
  { 'History ID': 'T26', 'Maintenance Year': '2026', 'History Source': 'Yearly Tracker' },
  { 'History ID': 'L23', 'Maintenance Year': '2023', 'History Source': 'Last Execute' },
  { 'History ID': 'OWN24', 'Maintenance Date': '2024-05-01' },
  { 'History ID': 'WO1', 'Maintenance Date': '2026-12-27', 'Maintenance Year': '2026', 'History Source': 'Work Order' },
  { 'History ID': 'WO2', 'Maintenance Date': '2026-12-27', 'Maintenance Year': '2026', 'History Source': 'Work Order' },
  { 'History ID': 'WO3', 'Maintenance Date': '2027-01-02', 'Maintenance Year': '2027', 'History Source': 'Work Order' },
]

describe('maintenance history page', () => {
  it('leaves out only tracker records before its latest year', () => {
    expect([...olderTrackerRows(rows)].map((row) => row['History ID'])).toEqual(['T05', 'L23'])
  })

  it('puts the newest on top, and the last entered first on the same day', () => {
    expect(newestFirst(rows).map((row) => row['History ID'])).toEqual(['WO3', 'WO2', 'WO1', 'T26', 'OWN24', 'L23', 'T05'])
    expect(newestFirst([...rows, { 'History ID': 'NEW' }])[0]['History ID']).toBe('NEW')
  })
})
