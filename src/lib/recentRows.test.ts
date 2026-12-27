import { describe, expect, it } from 'vitest'
import { newestFirst, olderImportedRows } from './recentRows'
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

describe('pages with recent records', () => {
  it('keeps the five latest tracker records and everything added in the app', () => {
    const tracker = Array.from({ length: 8 }, (_, index): DataRow =>
      ({ 'History ID': `T${index}`, 'Maintenance Year': String(2019 + index), 'History Source': index % 2 ? 'Yearly Tracker' : 'Last Execute' }))
    const own = rows.filter((row) => !['Yearly Tracker', 'Last Execute'].includes(String(row['History Source'])))
    expect([...olderImportedRows('Maintenance_History', [...tracker, ...own])].map((row) => row['History ID'])).toEqual(['T2', 'T1', 'T0'])
  })

  it('puts the newest on top, and the last entered first on the same day', () => {
    expect(newestFirst('Maintenance_History', rows).map((row) => row['History ID'])).toEqual(['WO3', 'WO2', 'WO1', 'T26', 'OWN24', 'L23', 'T05'])
    expect(newestFirst('Maintenance_History', [...rows, { 'History ID': 'NEW' }])[0]['History ID']).toBe('NEW')
  })

  it('does the same for stock transactions', () => {
    const transactions = [
      ...[21, 20, 19, 18, 17, 16, 15].map((day, index): DataRow => ({ 'Transaction ID': `TXN-000${index + 1}`, 'Transaction Date': `2026-12-${day}` })),
      { 'Transaction ID': 'TXN-261227-DW59', 'Transaction Date': '2026-12-27' },
      { 'Transaction ID': 'TXN-WO-2612-KN-001-BRG67', 'Transaction Date': '2026-12-27' },
    ]
    const older = olderImportedRows('Stock_Transactions', transactions)
    expect(newestFirst('Stock_Transactions', transactions.filter((row) => !older.has(row))).map((row) => row['Transaction ID']))
      .toEqual(['TXN-WO-2612-KN-001-BRG67', 'TXN-261227-DW59', 'TXN-0001', 'TXN-0002', 'TXN-0003', 'TXN-0004', 'TXN-0005'])
  })

  it('leaves other pages alone', () => {
    expect(newestFirst('Inventory', rows)).toBe(rows)
    expect(olderImportedRows('Inventory', rows).size).toBe(0)
  })
})
