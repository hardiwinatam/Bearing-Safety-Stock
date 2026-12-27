import type { WorkbookData } from '../types'

const initialsStorageKey = 'mcci-bearing-management-initials-v1'

export function cleanInitials(value: string): string {
  return value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4)
}

/** The initials that someone without an account last used on this device, so that they type them only once. */
export function readInitials(): string {
  try {
    return cleanInitials(window.localStorage.getItem(initialsStorageKey) ?? '')
  } catch {
    return ''
  }
}

export function rememberInitials(initials: string): void {
  try {
    window.localStorage.setItem(initialsStorageKey, initials)
  } catch {
    // The initials are only a convenience; the work order itself is saved elsewhere.
  }
}

/**
 * The next work order number, such as WO-2612-KN-001: year and month, the account ID or initials, and a
 * number that restarts every month. The ID keeps numbers apart, because each device counts on its own.
 */
export function nextWorkOrderId(data: WorkbookData, initials: string, today = new Date()): string {
  if (!initials) return ''
  const month = `${String(today.getFullYear()).slice(-2)}${String(today.getMonth() + 1).padStart(2, '0')}`
  const prefix = `WO-${month}-${initials}-`
  // Stock and history records keep the number of a deleted order, so they count as used too.
  const last = [data.Work_Orders, data.Stock_Transactions, data.Maintenance_History]
    .flatMap((rows) => rows ?? [])
    .map((row) => String(row['Work Order ID'] ?? '').trim().toUpperCase())
    .filter((id) => id.startsWith(prefix) && /^\d+$/.test(id.slice(prefix.length)))
    .reduce((highest, id) => Math.max(highest, Number(id.slice(prefix.length))), 0)
  return `${prefix}${String(last + 1).padStart(3, '0')}`
}
