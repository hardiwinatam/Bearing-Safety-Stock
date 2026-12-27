import { describe, expect, it } from 'vitest'
import { emptyWorkbook } from '../data/sheets'
import type { DataRow } from '../types'
import { daysText, motorOverhauls, todaysOverhauls } from './upcomingOverhauls'

const today = '2026-12-27'
const order = (id: string, equipmentId: string, date: string, values = {}): DataRow => ({
  'Work Order ID': id, 'Equipment ID': equipmentId, 'Maintenance Type': 'Overhaul', 'Maintenance Status': 'Planned', 'Planned Date': date, ...values,
})
const schedule = (equipmentId: string, last: string, next: string, cycle: string, values = {}): DataRow => ({
  'Schedule ID': `S-${equipmentId}`, 'Equipment ID': equipmentId, 'Last Overhaul Year': last, 'Next Overhaul Year': next, 'Source Cycle': cycle, ...values,
})
const done = (equipmentId: string, year: string, values = {}): DataRow => ({
  'Equipment ID': equipmentId, 'Maintenance Type': 'Overhaul', 'Maintenance Year': year, 'History Source': 'Yearly Tracker', ...values,
})
function book(schedules: DataRow[], history: DataRow[] = [], orders: DataRow[] = []) {
  const ids = [...new Set([...schedules, ...orders].map((row) => String(row['Equipment ID'])))]
  return { ...emptyWorkbook(), Equipment_Master: ids.map((id) => ({ 'Equipment ID': id, 'Equipment Tag': id })), Overhaul_Schedule: schedules, Maintenance_History: history, Work_Orders: orders }
}
const list = (items: ReturnType<typeof motorOverhauls>['upcoming']) => items.map((item) => [item.equipment['Equipment ID'], item.dueYear])

describe('today\'s overhauls', () => {
  it('has open overhaul orders for today and earlier only', () => {
    const data = book([], [], [
      order('TODAY', 'A', today), order('LATE', 'B', '25/12/2026', { 'Maintenance Status': 'In Progress' }), order('NEXT', 'C', '2026-12-28'),
      order('DONE', 'D', today, { 'Maintenance Status': 'Completed' }), order('REPAIR', 'E', today, { 'Maintenance Type': 'Repair' }), order('NO-DATE', 'F', ''),
    ])
    expect(todaysOverhauls(data, today).map((item) => [item.order['Work Order ID'], daysText(item.date, today)]))
      .toEqual([['LATE', 'Terlambat 2 hari'], ['TODAY', 'Hari ini']])
    expect([daysText('2026-12-28', today), daysText('2027-01-03', today), daysText(null, today)]).toEqual(['Besok', '7 hari lagi', 'Belum ada tanggal'])
  })
})

describe('upcoming overhauls', () => {
  it('uses the tracker\'s next year and separates overdue motors', () => {
    const { upcoming, overdue } = motorOverhauls(book([
      schedule('NEXT', '2023', '2027', '4'), schedule('NOW', '2020', '2026', '6'), schedule('FAR', '2024', '2028', '4'),
      schedule('LATE', '2021', '2025', '4'), schedule('GONE', '2020', '2026', '6', { 'Schedule Status': 'Cancelled' }),
    ]), today)
    expect(list(upcoming)).toEqual([['NOW', 2026], ['NEXT', 2027]])
    expect(list(overdue)).toEqual([['LATE', 2025]])
  })

  it('counts on from the last overhaul in the history, and never invents an interval', () => {
    const { upcoming, overdue } = motorOverhauls(book(
      [schedule('REDONE', '2018', '2022', '2'), schedule('BREAKDOWN', '2018', '2022', 'BM'), schedule('UNKNOWN', '2020', '', '')],
      [done('REDONE', '2025'), done('BREAKDOWN', '2025')],
    ), today)
    expect(list(upcoming)).toEqual([['REDONE', 2027]])
    expect(overdue).toEqual([])
  })

  it('moves on when an overhaul is completed in the app, even before the planned year', () => {
    const inApp = done('A', '2026', { 'Maintenance Date': '2026-12-20', 'History Source': 'Work Order' })
    const due = (cycle: string) => list(motorOverhauls(book([schedule('A', '2026', '2027', cycle, { 'Schedule Status': 'Completed' })], [inApp]), today).upcoming)
    expect(due('1')).toEqual([['A', 2027]])
    expect(due('4')).toEqual([])
    expect(due('')).toEqual([])
  })

  it('puts motors with a later order first, and leaves today\'s to the other list', () => {
    const { upcoming, overdue } = motorOverhauls(book(
      [schedule('A', '2020', '2026', '6'), schedule('B', '2021', '2025', '4'), schedule('C', '2020', '2026', '6')], [],
      [order('W1', 'B', '2027-02-01'), order('W2', 'FAR', '2027-01-05'), order('W3', 'C', today)],
    ), today)
    expect(upcoming.map((item) => [item.equipment['Equipment ID'], item.order?.['Work Order ID']])).toEqual([['FAR', 'W2'], ['B', 'W1'], ['A', undefined]])
    expect(overdue).toEqual([])
  })
})
