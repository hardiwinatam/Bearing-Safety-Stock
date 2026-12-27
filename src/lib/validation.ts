import { columnsBySheet } from '../data/sheets'
import { sheetNames } from '../types'
import type { DataRow, WorkbookData } from '../types'

export function validateRows(sheetName: string, rows: DataRow[], data?: WorkbookData): string | null {
  const knownName = sheetNames.find((name) => name === sheetName)
  if (!knownName) return null
  const idColumn = columnsBySheet[knownName][0]
  if (rows.some((row) => !String(row[idColumn] ?? '').trim())) return `Each record must include a ${idColumn}.`
  const ids = rows.map((row) => String(row[idColumn] ?? '').trim())
  if (new Set(ids).size !== ids.length) return `${idColumn} values must be unique.`
  if (knownName === 'Bearing_Master') {
    const codes = rows.map((row) => String(row['Bearing Code'] ?? '').trim()).filter(Boolean)
    if (new Set(codes).size !== codes.length) return 'Each bearing code must have one unique master record.'
  }
  if (knownName === 'Equipment_Master') {
    const duplicateTag = rows.some((row, index) => {
      const tag = String(row['Equipment Tag'] ?? '').trim().toLowerCase()
      return Boolean(tag) && rows.some((other, otherIndex) =>
        otherIndex !== index && String(other['Equipment Tag'] ?? '').trim().toLowerCase() === tag,
      )
    })
    if (duplicateTag) return 'Equipment Tag values must be unique when provided.'
  }
  if (knownName === 'Inventory') {
    const bearingIds = rows.map((row) => String(row['Bearing ID'] ?? '').trim()).filter(Boolean)
    const duplicate = bearingIds.find((id, index) => bearingIds.indexOf(id) !== index)
    if (duplicate) return `Bearing ${duplicate} already has an inventory record. Edit that record instead of adding another.`
  }
  if (knownName === 'Bearing_Mapping') {
    const positions = rows
      .map((row) => `${String(row['Equipment ID'] ?? '').trim()}|${String(row['Bearing Position'] ?? '').trim().toLowerCase()}`)
      .filter((position) => !position.startsWith('|') && !position.endsWith('|'))
    if (new Set(positions).size !== positions.length) return 'An equipment can have only one mapping per bearing position.'
  }
  if (data) {
    const equipmentIds = new Set((data.Equipment_Master ?? []).map((row) => String(row['Equipment ID'] ?? '').trim()))
    const bearingIds = new Set((data.Bearing_Master ?? []).map((row) => String(row['Bearing ID'] ?? '').trim()))
    const bearingReferenceSheets = ['Inventory', 'Stock_Transactions', 'Safety_Stock_Analysis']
    if (['Bearing_Mapping', 'Identification_Log', 'Maintenance_History', 'Overhaul_Schedule', 'Work_Orders', 'Spare_Compatibility'].includes(knownName)) {
      const equipmentId = rows.find((row) => {
        const id = String(row['Equipment ID'] ?? '').trim()
        return id && !equipmentIds.has(id)
      })?.['Equipment ID']
      if (equipmentId) return `${knownName} references unknown Equipment ID ${String(equipmentId)}.`
    }
    if (['Bearing_Mapping', 'Identification_Log', 'Work_Orders', 'Spare_Compatibility'].includes(knownName)
      && rows.some((row) => !String(row['Equipment ID'] ?? '').trim())) {
      return `Each ${knownName.replaceAll('_', ' ')} record must reference an Equipment ID.`
    }
    if (knownName === 'Bearing_Mapping') {
      if (rows.some((row) => !['de', 'nde', 'load side', 'fan side'].includes(String(row['Bearing Position'] ?? '').trim().toLowerCase()))) {
        return 'Bearing Position must be DE, NDE, Load Side, or Fan Side.'
      }
      const bearingId = rows.find((row) => {
        const id = String(row['Bearing ID'] ?? '').trim()
        return id && !bearingIds.has(id)
      })?.['Bearing ID']
      if (bearingId) return `Bearing_Mapping references unknown Bearing ID ${String(bearingId)}.`
    }
    if (knownName === 'Equipment_Master') {
      const relatedSheets = ['Bearing_Mapping', 'Identification_Log', 'Maintenance_History', 'Overhaul_Schedule', 'Work_Orders', 'Spare_Compatibility']
      const unknownReference = relatedSheets.flatMap((name) => data[name] ?? []).find((row) => {
        const id = String(row['Equipment ID'] ?? '').trim()
        return id && !equipmentIds.has(id)
      })?.['Equipment ID']
      if (unknownReference) return `Cannot change Equipment ID while it is referenced by other records (${String(unknownReference)}).`
    }
    if (knownName === 'Spare_Motor') {
      const spareMotorIds = new Set(rows.map((row) => String(row['Spare Motor ID'] ?? '').trim()))
      const unknownReference = ['Stock_Transactions', 'Spare_Compatibility']
        .flatMap((name) => data[name] ?? [])
        .find((row) => {
          const id = String(row['Spare Motor ID'] ?? '').trim()
          return id && !spareMotorIds.has(id)
        })?.['Spare Motor ID']
      if (unknownReference) return `Cannot change Spare Motor ID while it is referenced by compatibility or stock transactions (${String(unknownReference)}).`
    }
    if (bearingReferenceSheets.includes(knownName)) {
      const bearingId = rows.find((row) => {
        const id = String(row['Bearing ID'] ?? '').trim()
        return id && !bearingIds.has(id)
      })?.['Bearing ID']
      if (bearingId) return `${knownName} references unknown Bearing ID ${String(bearingId)}.`
    }
    if (knownName === 'Bearing_Master') {
      const relatedSheets = ['Bearing_Mapping', ...bearingReferenceSheets]
      const unknownReference = relatedSheets.flatMap((name) => data[name] ?? []).find((row) => {
        const id = String(row['Bearing ID'] ?? '').trim()
        return id && !bearingIds.has(id)
      })?.['Bearing ID']
      if (unknownReference) return `Cannot change Bearing ID while it is referenced by other records (${String(unknownReference)}).`
    }
  }
  if (knownName === 'Spare_Compatibility') {
    const invalidApproval = rows.some((row) => {
      if (String(row['Approval Status'] ?? '').toLowerCase() !== 'approved') return false
      return !String(row['Approved By'] ?? '').trim()
        || ['Voltage Compatible', 'Frequency Compatible', 'RPM Compatible', 'Frame Compatible', 'Mounting Compatible', 'Shaft Compatible', 'Electrical Compatible']
          .some((column) => String(row[column] ?? '').toLowerCase() !== 'yes')
        || String(row['Operational Suitability'] ?? '').toLowerCase() !== 'suitable'
    })
    if (invalidApproval) return 'Approval requires an approver, Yes for every electrical/mechanical compatibility check, and Suitable operational suitability.'
  }
  if (knownName === 'Stock_Transactions') {
    const invalidTransaction = rows.find((row) => {
      const itemType = String(row['Item Type'] ?? '').trim().toLowerCase()
      const bearingId = String(row['Bearing ID'] ?? '').trim()
      const spareMotorId = String(row['Spare Motor ID'] ?? '').trim()
      if (itemType && !['bearing', 'spare motor'].includes(itemType)) return true
      if (bearingId && spareMotorId) return true
      return itemType === 'spare motor' ? !spareMotorId : !bearingId
    })
    if (invalidTransaction) return 'Each stock transaction must reference either one bearing or one spare motor that matches its Item Type.'
    if (data) {
      const spareMotorIds = new Set((data.Spare_Motor ?? []).map((row) => String(row['Spare Motor ID'] ?? '').trim()))
      const unknownSpareMotor = rows.find((row) => {
        const id = String(row['Spare Motor ID'] ?? '').trim()
        return id && !spareMotorIds.has(id)
      })?.['Spare Motor ID']
      if (unknownSpareMotor) return `Stock_Transactions references unknown Spare Motor ID ${String(unknownSpareMotor)}.`
    }
  }
  return null
}

/** Blocks renaming a work order that history or stock transactions already point to. */
export function validateWorkOrderRename(previousId: string, nextId: string, data: WorkbookData): string | null {
  if (!previousId || previousId === nextId) return null
  const referenced = ['Maintenance_History', 'Stock_Transactions']
    .flatMap((name) => data[name] ?? [])
    .some((row) => String(row['Work Order ID'] ?? '').trim() === previousId)
  return referenced ? `Cannot change Work Order ID ${previousId} while history or stock transactions refer to it.` : null
}
