import { describe, expect, it } from 'vitest'
import { cleanInitials, nextWorkOrderId } from './workOrderId'
import type { WorkbookData } from '../types'

describe('work order numbers', () => {
  const december = new Date(2026, 11, 27)
  const orders = (...ids: string[]) => ({ Work_Orders: ids.map((id) => ({ 'Work Order ID': id })) }) as unknown as WorkbookData

  it('starts at 001 and continues after the highest number of that technician', () => {
    expect(nextWorkOrderId(orders(), 'KN', december)).toBe('WO-2612-KN-001')
    expect(nextWorkOrderId(orders('WO-2612-KN-001', 'WO-2612-KN-009', 'WO-2612-AB-030', 'WO-261227-G7JF', '4500123'), 'KN', december)).toBe('WO-2612-KN-010')
  })

  it('restarts every month', () => {
    expect(nextWorkOrderId(orders('WO-2612-KN-007'), 'KN', new Date(2027, 0, 1))).toBe('WO-2701-KN-001')
  })

  it('does not reuse the number of a deleted order that still has stock records', () => {
    const data = { ...orders(), Stock_Transactions: [{ 'Work Order ID': 'WO-2612-KN-002' }] } as unknown as WorkbookData
    expect(nextWorkOrderId(data, 'KN', december)).toBe('WO-2612-KN-003')
  })

  it('needs initials, and tidies them', () => {
    expect(nextWorkOrderId(orders(), '', december)).toBe('')
    expect(cleanInitials(' k.n 1')).toBe('KN')
  })
})
