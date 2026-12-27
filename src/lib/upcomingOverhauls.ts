import type { DataRow, WorkbookData } from '../types'
import { isOverhaul } from './bearingList'
import { exactDate, isOverhaulYear } from './safetyStock'
import { isClosedOrder } from './workOrders'

export interface MotorOverhaul {
  equipment: DataRow
  /** Year of the last overhaul in the maintenance history or the tracker, when known. */
  lastYear: number | null
  /** Year the next overhaul is due, or null for a motor that is only here because of its work order. */
  dueYear: number | null
  /** Exact due date, when someone entered one. */
  dueDate: string | null
  /** Daily, SDM or Grade review. */
  overhaulClass: string
  /** Open overhaul work order for a later day, or without a day. */
  order: DataRow | null
}

const text = (value: unknown): string => String(value ?? '').trim()
const year = (value: unknown): number | null => isOverhaulYear(text(value)) ? Number(text(value)) : null

/** Years between overhauls from the tracker. Marks such as "BM" (run until it breaks) are not an interval. */
function cycleYears(schedule: DataRow): number | null {
  const cycle = Number(text(schedule['Source Cycle']) || NaN)
  return Number.isInteger(cycle) && cycle > 0 && cycle <= 30 ? cycle : null
}

interface LastOverhaul { any: number | null; inApp: number | null }

/** The tracker's next year, unless the motor was overhauled since. Then it is the last overhaul plus the cycle. */
function nextDue(schedule: DataRow, last: LastOverhaul): { year: number; date: string | null } | null {
  const date = exactDate(schedule['Next Overhaul Date'])
  const planned = date ? Number(date.slice(0, 4)) : year(schedule['Next Overhaul Year']) ?? year(schedule['Next Overhaul Date'])
  const plannedFrom = year(schedule['Last Overhaul Year'])
  const doneSince = last.any !== null && planned !== null && last.any >= planned
  const doneInApp = last.inApp !== null && (text(schedule['Schedule Status']).toLowerCase() === 'completed' || (plannedFrom ?? 0) < last.inApp)
  if (planned !== null && !doneSince && !doneInApp) return { year: planned, date }
  const cycle = cycleYears(schedule)
  return last.any !== null && cycle !== null ? { year: last.any + cycle, date: null } : null
}

export interface TodayOverhaul {
  order: DataRow
  date: string
}

/** Open overhaul work orders planned for today or earlier, the one waiting longest first. */
export function todaysOverhauls(data: WorkbookData, today: string): TodayOverhaul[] {
  return (data.Work_Orders ?? [])
    .filter((order) => isOverhaul(order) && !isClosedOrder(order))
    .flatMap((order) => {
      const date = exactDate(order['Planned Date'])
      return date && date <= today ? [{ order, date }] : []
    })
    .sort((left, right) => left.date.localeCompare(right.date))
}

/** Says how far away a planned day is, in the Dashboard's language. */
export function daysText(date: string | null, today: string): string {
  if (!date) return 'Belum ada tanggal'
  const days = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000)
  if (days === 0) return 'Hari ini'
  if (days === 1) return 'Besok'
  return days < 0 ? `Terlambat ${-days} hari` : `${days} hari lagi`
}

/**
 * Works out from the maintenance history which motors are due for an overhaul: `overdue` before this year,
 * `upcoming` this year and next. Motors without an interval and demolished motors are left out. A motor with
 * an open work order for a later day is first in `upcoming`; one with an order for today or earlier is left
 * out, because it is in today's list.
 */
export function motorOverhauls(data: WorkbookData, today: string): { upcoming: MotorOverhaul[]; overdue: MotorOverhaul[] } {
  const thisYear = Number(today.slice(0, 4))
  const equipmentById = new Map((data.Equipment_Master ?? []).map((row) => [text(row['Equipment ID']), row]))
  const last = new Map<string, LastOverhaul>()
  const addLast = (id: string, done: number | null, inApp = false) => {
    if (done === null || done > thisYear) return
    const known = last.get(id) ?? { any: null, inApp: null }
    last.set(id, { any: Math.max(known.any ?? 0, done), inApp: inApp ? Math.max(known.inApp ?? 0, done) : known.inApp })
  }
  for (const row of data.Maintenance_History ?? []) {
    if (!isOverhaul(row)) continue
    addLast(text(row['Equipment ID']), year(exactDate(row['Maintenance Date'])?.slice(0, 4)) ?? year(row['Maintenance Year']),
      !['yearly tracker', 'last execute'].includes(text(row['History Source']).toLowerCase()) && Boolean(exactDate(row['Maintenance Date'])))
  }
  const schedules = new Map<string, DataRow[]>()
  for (const schedule of data.Overhaul_Schedule ?? []) {
    const id = text(schedule['Equipment ID'])
    if (!equipmentById.has(id) || text(schedule['Schedule Status']).toLowerCase() === 'cancelled') continue
    addLast(id, year(exactDate(schedule['Last Overhaul Date'])?.slice(0, 4)) ?? year(schedule['Last Overhaul Year']))
    schedules.set(id, [...schedules.get(id) ?? [], schedule])
  }
  const orders = new Map<string, DataRow>()
  const inTodaysList = new Set<string>()
  for (const order of data.Work_Orders ?? []) {
    const id = text(order['Equipment ID'])
    if (!isOverhaul(order) || isClosedOrder(order)) continue
    const date = exactDate(order['Planned Date'])
    if (date && date <= today) inTodaysList.add(id)
    else if (!orders.has(id) || (date ?? '9999') < (exactDate(orders.get(id)?.['Planned Date']) ?? '9999')) orders.set(id, order)
  }

  const upcoming: MotorOverhaul[] = []
  const overdue: MotorOverhaul[] = []
  for (const [id, equipment] of equipmentById) {
    const order = orders.get(id) ?? null
    const demolished = text(equipment['Operating Status']).toLowerCase() === 'demolished'
    if (!order && (inTodaysList.has(id) || demolished || !schedules.has(id))) continue
    const all = schedules.get(id) ?? []
    const open = all.filter((schedule) => text(schedule['Schedule Status']).toLowerCase() !== 'completed')
    const known = last.get(id) ?? { any: null, inApp: null }
    const next = (open.length ? open : all)
      .map((schedule) => ({ due: nextDue(schedule, known), schedule }))
      .filter((item) => item.due !== null)
      .sort((left, right) => (left.due?.date ?? `${left.due?.year}-12-31`).localeCompare(right.due?.date ?? `${right.due?.year}-12-31`))[0]
    if (!order && !next) continue
    const item: MotorOverhaul = {
      equipment, order, lastYear: known.any, dueYear: next?.due?.year ?? null, dueDate: next?.due?.date ?? null,
      overhaulClass: text((next?.schedule ?? all[0])?.['Overhaul Class']) || 'Grade review',
    }
    if (order) upcoming.push(item)
    else if (item.dueDate ? item.dueDate < today : (item.dueYear ?? 0) < thisYear) overdue.push(item)
    else if ((item.dueYear ?? 0) <= thisYear + 1) upcoming.push(item)
  }

  const dueKey = (item: MotorOverhaul) => item.dueDate ?? `${item.dueYear}-12-31`
  const byDue = (left: MotorOverhaul, right: MotorOverhaul) => dueKey(left).localeCompare(dueKey(right))
    || text(left.equipment['Equipment Tag']).localeCompare(text(right.equipment['Equipment Tag']), 'en', { numeric: true })
  const orderKey = (item: MotorOverhaul) => exactDate(item.order?.['Planned Date']) ?? '9999'
  upcoming.sort((left, right) => Number(Boolean(right.order)) - Number(Boolean(left.order))
    || (left.order && right.order ? orderKey(left).localeCompare(orderKey(right)) : 0) || byDue(left, right))
  // The most recent ones first: years-old ones mostly need a check of the tracker.
  overdue.sort((left, right) => (right.dueYear ?? 0) - (left.dueYear ?? 0) || byDue(left, right))
  return { upcoming, overdue }
}
