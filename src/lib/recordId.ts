import { localDateValue } from './values'

const idPrefixes: Record<string, string> = {
  Equipment_Master: 'EQ', Bearing_Master: 'BRG', Bearing_Mapping: 'MAP', Identification_Log: 'ID', Inventory: 'INV',
  Stock_Transactions: 'TXN', Maintenance_History: 'HIS', Overhaul_Schedule: 'OVH', Work_Orders: 'WO',
  Spare_Motor: 'SPM', Spare_Compatibility: 'CMP', Safety_Stock_Analysis: 'SSA',
}

/** Date plus random letters, so two technicians adding records at the same time do not get the same ID. */
export function newRecordId(sheetName: string, existing: Set<string>): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  for (;;) {
    const suffix = Array.from(crypto.getRandomValues(new Uint8Array(4)), (value) => letters[value % letters.length]).join('')
    const id = `${idPrefixes[sheetName] ?? 'NEW'}-${localDateValue().slice(2).replaceAll('-', '')}-${suffix}`
    if (!existing.has(id)) return id
  }
}
