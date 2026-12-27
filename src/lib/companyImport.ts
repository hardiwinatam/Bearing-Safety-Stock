import * as XLSX from 'xlsx'
import { emptyWorkbook } from '../data/sheets'
import { normalizeEquipmentType, overhaulClassFromMotorGrade } from './equipment'
import { readCellValues } from './workbook'
import type { DataRow, WorkbookData } from '../types'

interface SourceWorkbook {
  fileName: string
  workbook: XLSX.WorkBook
}

interface SourceTable {
  fileName: string
  sheetName: string
  headers: string[]
  rows: unknown[][]
}

export interface CompanyImportResult {
  data: WorkbookData
  summary: string
  warnings: string[]
}

/** Plant areas in the motor database that MCCI does not manage in this app. Their motors are not imported. */
const excludedAreas = ['PET']

const normalizeHeader = (value: unknown): string =>
  String(value ?? '').toLowerCase().replace(/[\r\n]+/g, ' ').replace(/[^a-z0-9]/g, '')

const text = (value: unknown): string =>
  value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? '').trim()

function isPlaceholder(value: string): boolean {
  return ['', '-', '--', 'n/a', 'na', 'unknown', 'tbd', 'none'].includes(value.toLowerCase())
}

function isUnidentifiedBearingLabel(value: string): boolean {
  return isPlaceholder(value) || ['noatnameplate', 'nameplateunavailable', 'notidentified', 'notavailable', 'metalbearing']
    .includes(bearingKey(value))
}

function findMatchingSourceTable(workbooks: SourceWorkbook[], requiredHeaders: string[]): SourceTable | null {
  const required = requiredHeaders.map(normalizeHeader)
  for (const source of workbooks) {
    for (const sheetName of source.workbook.SheetNames) {
      const sheet = source.workbook.Sheets[sheetName]
      if (!sheet) continue
      const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: '',
        raw: false,
        blankrows: false,
      })
      const headerIndex = grid.slice(0, 40).findIndex((row) => {
        const headers = row.map(normalizeHeader)
        return required.every((header) => headers.includes(header))
      })
      if (headerIndex < 0) continue
      return {
        fileName: source.fileName,
        sheetName,
        headers: grid[headerIndex].map((cell) => String(cell ?? '').trim()),
        rows: grid.slice(headerIndex + 1),
      }
    }
  }
  return null
}

function findSourceTable(
  workbooks: SourceWorkbook[],
  requiredHeaders: string[],
  label: string,
): SourceTable {
  const table = findMatchingSourceTable(workbooks, requiredHeaders)
  if (table) return table
  throw new Error(`Could not find the ${label} table in the selected workbooks.`)
}

function findOverhaulSourceTable(workbooks: SourceWorkbook[]): SourceTable {
  const namedTrackers = workbooks.filter(({ fileName }) => /long[\s_-]*term|overhaul/i.test(fileName))
  const sources = namedTrackers.length ? namedTrackers : workbooks
  const table = findMatchingSourceTable(sources, [
    'Tag No.', 'Last Execute', 'Next Execute', 'Cycle', 'Daily/SDM',
  ])
  if (table) return table
  throw new Error('Could not find the long-term overhaul tracker with its Daily/SDM classification. Select the tracker workbook together with the bearing-stock and motor-database workbooks.')
}

function valueAt(table: SourceTable, row: unknown[], ...aliases: string[]): unknown {
  const normalizedAliases = aliases.map(normalizeHeader)
  const index = table.headers.findIndex((header) => normalizedAliases.includes(normalizeHeader(header)))
  return index < 0 ? '' : row[index] ?? ''
}

function parseNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const source = text(value).replace(/\s/g, '').replace(/[^\d,.-]/g, '')
  if (!source) return null
  const comma = source.lastIndexOf(',')
  const period = source.lastIndexOf('.')
  let normalized = source
  if (comma >= 0 && period >= 0) {
    normalized = comma > period
      ? source.replace(/\./g, '').replace(',', '.')
      : source.replace(/,/g, '')
  } else if (comma >= 0) {
    const decimalDigits = source.length - comma - 1
    normalized = decimalDigits > 0 && decimalDigits <= 2
      ? source.replace(',', '.')
      : source.replace(/,/g, '')
  }
  const parsed = Number(normalized)
  return Number.isFinite(parsed) ? parsed : null
}

function parseFirstNumber(value: unknown): number | null {
  const match = text(value).match(/[-+]?\d+(?:[.,]\d+)?/)
  return match ? parseNumber(match[0]) : null
}

function parseDate(value: unknown): string {
  if (typeof value === 'number' && value > 20000 && value < 80000) {
    const date = XLSX.SSF.parse_date_code(value)
    if (date) {
      return `${String(date.y).padStart(4, '0')}-${String(date.m).padStart(2, '0')}-${String(date.d).padStart(2, '0')}`
    }
  }
  const source = text(value)
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(source)) {
    const [year, month, day] = source.split('-')
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
  }
  const namedMonth = source.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{2,4})$/)
  if (namedMonth) {
    const month = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
      .indexOf(namedMonth[2].toLowerCase()) + 1
    if (month) {
      const rawYear = Number(namedMonth[3])
      const year = rawYear < 100 ? (rawYear < 50 ? 2000 + rawYear : 1900 + rawYear) : rawYear
      return `${year}-${String(month).padStart(2, '0')}-${namedMonth[1].padStart(2, '0')}`
    }
  }
  const dayFirst = source.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/)
  if (dayFirst) {
    return `${dayFirst[3]}-${dayFirst[2].padStart(2, '0')}-${dayFirst[1].padStart(2, '0')}`
  }
  return ''
}

function parseYear(value: unknown): string {
  const source = text(value)
  if (/^(19|20|21)\d{2}$/.test(source)) return source
  const date = parseDate(value)
  return date ? date.slice(0, 4) : ''
}

function isCompletedOverhaulMarker(value: unknown): boolean {
  return /^v+$/i.test(text(value).replace(/\s/g, ''))
}

/** A finished overhaul in a year column is marked with the letter O, and sometimes with V. */
function isYearColumnMarker(value: unknown): boolean {
  return /^[ov]$/i.test(text(value))
}

function isDemolished(remarks: unknown): boolean {
  return /\bdemolish/i.test(text(remarks))
}

function maintenanceCategory(overhaulClass: string): string {
  if (overhaulClass === 'Daily') return 'Daily Planned Maintenance'
  if (overhaulClass === 'SDM') return 'Shutdown Maintenance (SDM)'
  return 'Overhaul category unclassified'
}

function normalizeOverhaulClass(value: unknown): string {
  const source = text(value).toLowerCase().replace(/\s+/g, '')
  if (source === 'daily') return 'Daily'
  if (source === 'sdm') return 'SDM'
  if (source === 'sdm/daily' || source === 'daily/sdm') return 'SDM/Daily'
  return isPlaceholder(source) ? 'Unclassified' : text(value)
}

function bearingKey(value: unknown): string {
  return text(value).toLowerCase().replace(/[^a-z0-9]/g, '')
}

/**
 * True when a stock description is this bearing code, optionally followed by a separate word such as the
 * maker ("6001 ZZC3 NSK"). A suffix joined to the code (22222E and 22222EK) or a clearance class
 * (6312 ZZ and 6312 ZZ C3) is a different bearing.
 */
function descriptionMatchesCode(description: string, code: string): boolean {
  const key = bearingKey(code)
  if (!key) return false
  let matched = 0
  let index = 0
  for (; index < description.length && matched < key.length; index += 1) {
    const character = bearingKey(description[index])
    if (!character) continue
    if (character !== key[matched]) return false
    matched += 1
  }
  if (matched < key.length) return false
  const rest = description.slice(index)
  return !rest.trim() || /^\s/.test(rest) && !/^\s*[/-]?\s*(?:C[1-5]|CM|CN|K)\b/i.test(rest)
}

function equipmentTagKey(value: unknown): string {
  return text(value).toUpperCase().replace(/\s+/g, ' ')
}

function compactEquipmentTag(value: unknown): string {
  return equipmentTagKey(value).replace(/[^A-Z0-9]/g, '')
}

function sourceRows(table: SourceTable, keyColumn: string): unknown[][] {
  return table.rows.filter((row) => !isPlaceholder(text(valueAt(table, row, keyColumn))))
}

function mergeText(primary: unknown, fallback: unknown): string {
  const first = text(primary)
  return isPlaceholder(first) ? text(fallback) : first
}

function descriptiveText(value: unknown): string {
  const result = text(value)
  return result === '0' ? '' : result
}

function availabilityStatus(sourceStatus: string): string {
  const normalized = sourceStatus.toLowerCase()
  if (normalized.includes('available') && !normalized.includes('unavailable')) return 'Available'
  if (normalized.includes('reserved')) return 'Reserved'
  if (normalized.includes('installed') || normalized.includes('in service')) return 'Installed / In Service'
  if (normalized.includes('repair')) return 'Under Repair'
  if (normalized.includes('unavailable')) return 'Unavailable'
  return ''
}

function stockLocation(row: unknown[], table: SourceTable): string {
  const locations = Array.from({ length: 6 }, (_, index) => {
    const location = text(valueAt(table, row, `Loc-${index + 1}`))
    const quantity = parseNumber(valueAt(table, row, `QTY${index + 1}`))
    return location ? `${location}${quantity === null ? '' : ` (${quantity})`}` : ''
  }).filter(Boolean)
  return locations.join('; ')
}

export async function readCompanySources(files: File[]): Promise<CompanyImportResult> {
  if (files.length < 3) {
    throw new Error('Select the bearing-stock, motor-database, and long-term-overhaul workbooks together.')
  }
  const workbooks = await Promise.all(files.map(async (file) => ({
    fileName: file.name,
    workbook: readCellValues(XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false, cellNF: true })),
  })))
  const stock = findSourceTable(workbooks, ['Code', 'Item Name', 'Stok Akhir'], 'bearing-stock')
  const motors = findSourceTable(workbooks, ['Tag Number', 'Manufacture', 'Bearing (Coupling)', 'Bearing (Fan)'], 'motor database')
  const overhauls = findOverhaulSourceTable(workbooks)
  // The tracker records finished overhauls in one column per year, headed by the year alone. Its "SDM 2024" and
  // "Daily 2024" columns are the plan for that year, so they are used only when the year columns are missing.
  const yearColumns = overhauls.headers.flatMap((header, index) => /^(19|20|21)\d{2}$/.test(header) ? [{ index, year: header }] : [])
  const thisYear = new Date().getFullYear()
  const trackedHistoryYears = [...new Set(yearColumns.length
    // The current year is not finished, so it is not compared with full years.
    ? yearColumns.map(({ year }) => year).filter((year) => Number(year) < thisYear)
    : overhauls.headers.flatMap((header) => {
      const match = header.match(/^(?:SDM|Daily)\s+((?:19|20|21)\d{2})$/i)
      return match ? [match[1]] : []
    }))].sort().join(', ')
  const spareMotors = findMatchingSourceTable(workbooks, ['LOKASI', 'TYPE MOTOR', 'AREA', 'TAG NO', 'QTY', 'STATUS', 'MANUFACTURE'])
  const data = emptyWorkbook()

  const stockRows = sourceRows(stock, 'Code')
  const allMotorRows = sourceRows(motors, 'Tag Number')
  const isExcluded = (row: unknown[]): boolean => excludedAreas.includes(text(valueAt(motors, row, 'Area')).toUpperCase())
  const motorRows = allMotorRows.filter((row) => !isExcluded(row))
  // Numbered over all motors, so leaving out an area does not change the Equipment ID of the others.
  const equipmentNumbers = new Map([...new Map(allMotorRows.map((row) => {
    const tag = text(valueAt(motors, row, 'Tag Number'))
    return [equipmentTagKey(tag), tag] as const
  }).reverse())].sort((left, right) => left[1].localeCompare(right[1])).map(([key], index) => [key, index + 1]))
  const overhaulRows = sourceRows(overhauls, 'Tag No.')
  const spareMotorRows = spareMotors ? sourceRows(spareMotors, 'TAG NO') : []
  const stockById = new Map<string, { id: string; description: string; sourceRow: unknown[] }>()
  for (const row of stockRows) {
    const id = text(valueAt(stock, row, 'Code'))
    const description = text(valueAt(stock, row, 'Item Name'))
    if (!id || !description) continue
    stockById.set(id.toLowerCase(), { id, description, sourceRow: row })
  }

  const displayCodeCounts = new Map<string, number>()
  for (const item of stockById.values()) {
    const key = item.description.toLowerCase()
    displayCodeCounts.set(key, (displayCodeCounts.get(key) ?? 0) + 1)
  }
  const bearingRows: DataRow[] = []
  for (const item of stockById.values()) {
    const duplicatedDescription = (displayCodeCounts.get(item.description.toLowerCase()) ?? 0) > 1
    const bearingCode = duplicatedDescription ? `${item.description} [${item.id}]` : item.description
    bearingRows.push({
      'Bearing ID': item.id,
      'Bearing Code': bearingCode,
      Manufacturer: '',
      'Bearing Type': '',
      'Bore (mm)': '',
      'Outer Diameter': '',
      Width: '',
      'Equivalent Bearing Code': item.id,
      Supplier: '',
      'Lead Time': '',
      MOQ: '',
      'Packaging Quantity': '',
      Remarks: item.description,
    })
  }

  const reviewedBearingCodes = new Map<string, string>()
  const ambiguousBearingCodes = new Set<string>()
  function resolveBearingId(code: string): string {
    const keyCode = bearingKey(code)
    const matches = [...stockById.values()].filter((item) =>
      keyCode.length >= 6 && descriptionMatchesCode(item.description, code),
    )
    if (matches.length === 1) return matches[0].id
    reviewedBearingCodes.set(keyCode, code)
    const nearMatch = keyCode.length >= 4
      ? [...stockById.values()].find((item) => bearingKey(item.description).startsWith(keyCode))
      : undefined
    if (matches.length > 1) ambiguousBearingCodes.add(keyCode)
    const existing = bearingRows.find((bearing) => bearingKey(bearing['Bearing Code']) === keyCode)
    if (existing) return String(existing['Bearing ID'])
    const bearingId = `OBS-BRG-${String(bearingRows.length + 1).padStart(4, '0')}`
    bearingRows.push({
      'Bearing ID': bearingId,
      'Bearing Code': code,
      Manufacturer: '',
      'Bearing Type': '',
      'Bore (mm)': '',
      'Outer Diameter': '',
      Width: '',
      'Equivalent Bearing Code': '',
      Supplier: '',
      'Lead Time': '',
      MOQ: '',
      'Packaging Quantity': '',
      Remarks: matches.length > 1
        ? 'Ambiguous match to bearing-stock descriptions; review before linking.'
        : nearMatch
          ? `Similar stock item: ${nearMatch.description} (${nearMatch.id}). Confirm it is the same bearing before linking.`
          : 'No matching bearing-stock description; review before linking.',
    })
    return bearingId
  }

  interface MotorRecord {
    tag: string
    master: unknown[]
    schedule?: unknown[]
  }
  const motorsByTag = new Map<string, MotorRecord>()
  for (const row of motorRows) {
    const tag = text(valueAt(motors, row, 'Tag Number'))
    const key = equipmentTagKey(tag)
    const existing = motorsByTag.get(key)
    if (existing) continue
    motorsByTag.set(key, { tag, master: row })
  }

  const scheduleByTag = new Map<string, unknown[]>()
  const overhaulRowsByTag = new Map<string, unknown[][]>()
  for (const row of overhaulRows) {
    const tag = text(valueAt(overhauls, row, 'Tag No.'))
    const key = equipmentTagKey(tag)
    const tagRows = overhaulRowsByTag.get(key) ?? []
    tagRows.push(row)
    overhaulRowsByTag.set(key, tagRows)
    const existing = scheduleByTag.get(key)
    const nextYear = Number(parseYear(valueAt(overhauls, row, 'Next Execute')) || 0)
    const existingYear = Number(parseYear(existing ? valueAt(overhauls, existing, 'Next Execute') : '') || 0)
    if (!existing || nextYear > existingYear) scheduleByTag.set(key, row)
  }
  const motorKeysByCompact = new Map<string, string[]>()
  for (const key of motorsByTag.keys()) {
    const compactKey = compactEquipmentTag(key)
    motorKeysByCompact.set(compactKey, [...(motorKeysByCompact.get(compactKey) ?? []), key])
  }
  const scheduleKeysByCompact = new Map<string, string[]>()
  for (const [key, row] of scheduleByTag) {
    const compactKey = compactEquipmentTag(valueAt(overhauls, row, 'Tag No.'))
    scheduleKeysByCompact.set(compactKey, [...(scheduleKeysByCompact.get(compactKey) ?? []), key])
  }
  const scheduleKeyByMotorKey = new Map<string, string>()
  const sourceKeyByMotorKey = new Map<string, string>()
  let ambiguousScheduleTagCount = 0
  for (const [sourceKey, row] of scheduleByTag) {
    if (motorsByTag.has(sourceKey)) {
      scheduleKeyByMotorKey.set(sourceKey, sourceKey)
      sourceKeyByMotorKey.set(sourceKey, sourceKey)
      continue
    }
    const compactKey = compactEquipmentTag(valueAt(overhauls, row, 'Tag No.'))
    const motorCandidates = motorKeysByCompact.get(compactKey) ?? []
    const scheduleCandidates = scheduleKeysByCompact.get(compactKey) ?? []
    if (motorCandidates.length === 1 && scheduleCandidates.length === 1) {
      scheduleKeyByMotorKey.set(motorCandidates[0], sourceKey)
      sourceKeyByMotorKey.set(motorCandidates[0], sourceKey)
    } else if (motorCandidates.length > 0) {
      ambiguousScheduleTagCount++
    }
  }
  for (const [key, motor] of motorsByTag) {
    motor.schedule = scheduleByTag.get(scheduleKeyByMotorKey.get(key) ?? key)
  }
  const duplicateMotorTagRows = motorRows.length - motorsByTag.size

  const orderedMotors = [...motorsByTag.entries()].sort((left, right) => left[1].tag.localeCompare(right[1].tag))
  const equipmentIdByTag = new Map<string, string>()
  const mappingRows: DataRow[] = []
  const identificationRows: DataRow[] = []
  const equipmentRows: DataRow[] = []
  const motorGradeByEquipmentId = new Map<string, string>()
  for (const [key, motor] of orderedMotors) {
    const equipmentId = `EQ-${String(equipmentNumbers.get(key)).padStart(4, '0')}`
    const masterValue = (...aliases: string[]): unknown => valueAt(motors, motor.master, ...aliases)
    const tag = motor.tag
    equipmentIdByTag.set(key, equipmentId)
    const matchedSourceKey = sourceKeyByMotorKey.get(key)
    if (matchedSourceKey) equipmentIdByTag.set(matchedSourceKey, equipmentId)
    const motorGrade = descriptiveText(masterValue('Motor Grade'))
    motorGradeByEquipmentId.set(equipmentId, motorGrade)
    const demolished = isDemolished(valueAt(overhauls, motor.schedule ?? [], 'Remarks'))
    const remarks = [
      text(masterValue('Remaks-1')),
      text(masterValue('Remarks2')),
    ].filter((value) => !isPlaceholder(value))
    equipmentRows.push({
      'Equipment ID': equipmentId,
      'Equipment Tag': tag,
      'Equipment Name': descriptiveText(masterValue('Operation')),
      'Equipment Type': normalizeEquipmentType(descriptiveText(masterValue('Type Motor'))),
      'Location / Plant Area': descriptiveText(masterValue('Area')),
      'Process Unit': '',
      Manufacturer: descriptiveText(masterValue('MANUFACTURE')),
      Model: descriptiveText(masterValue('TYPE')),
      'Power Rating (kW)': parseFirstNumber(masterValue('Capacity (KW) & Pole', 'KW')),
      Voltage: descriptiveText(masterValue('VOLT', 'Voltage')),
      Current: descriptiveText(masterValue('AMP. (A)', 'AMPERE')),
      Frequency: '',
      RPM: parseNumber(masterValue('Rpm')),
      'Serial Number': descriptiveText(masterValue('Serial No')),
      'Frame Size': descriptiveText(masterValue('FRAME')),
      Mounting: '',
      Criticality: '',
      'Motor Grade': motorGrade,
      'Operating Status': demolished ? 'Demolished' : '',
      Remarks: remarks.join('; '),
    })

    for (const [position, aliases] of [
      ['Load Side', ['BEARING (COUPLING)', 'Bearing Load']],
      ['Fan Side', ['BEARING (FAN)', 'Bearing Fan']],
    ] as const) {
      const code = mergeText(valueAt(motors, motor.master, ...aliases), valueAt(overhauls, motor.schedule ?? [], ...aliases))
      if (!code) continue
      const mappingId = `MAP-${String(mappingRows.length + 1).padStart(4, '0')}`
      const unidentified = isUnidentifiedBearingLabel(code)
      const bearingId = unidentified ? '' : resolveBearingId(code)
      mappingRows.push({
        'Mapping ID': mappingId,
        'Equipment ID': equipmentId,
        'Bearing ID': bearingId,
        'Bearing Position': position,
        'Quantity per Position': 1,
        'Identification Status': unidentified ? 'Unidentified' : 'Identified',
        'Verification Status': 'Pending',
        'Source of Information': `${motors.fileName} · ${motors.sheetName}`,
        'Verified By': '',
        'Verification Date': '',
        Remarks: `Source bearing label: ${code}`,
      })
      if (unidentified && !demolished) {
        identificationRows.push({
          'Identification ID': `ID-${String(identificationRows.length + 1).padStart(4, '0')}`,
          'Equipment ID': equipmentId,
          'Bearing Position': position,
          'Proposed Bearing Code': '',
          'Identification Status': 'Unidentified',
          'Verification Status': 'Pending',
          'Source of Information': `${motors.fileName} · ${motors.sheetName}`,
          'Identified By': '',
          'Identification Date': '',
          'Verified By': '',
          'Verification Date': '',
          Remarks: `Source label indicates an unidentified bearing: ${code}`,
        })
      }
    }
  }

  const spareRows: DataRow[] = []
  const seenSpareIds = new Set<string>()
  let unknownSpareStatusCount = 0
  if (spareMotors) {
    for (const row of spareMotorRows) {
      const sourceId = text(valueAt(spareMotors, row, 'NO'))
      const spareMotorId = sourceId && !seenSpareIds.has(sourceId.toLowerCase())
        ? sourceId
        : `SPM-${String(spareRows.length + 1).padStart(4, '0')}`
      seenSpareIds.add(spareMotorId.toLowerCase())
      const sourceStatus = descriptiveText(valueAt(spareMotors, row, 'STATUS'))
      const normalizedStatus = availabilityStatus(sourceStatus)
      if (sourceStatus && !normalizedStatus) unknownSpareStatusCount++
      const fanBearing = descriptiveText(valueAt(spareMotors, row, 'BEARING (FAN)'))
      const loadBearing = descriptiveText(valueAt(spareMotors, row, 'BEARING (COUPLING)'))
      if (fanBearing && !isUnidentifiedBearingLabel(fanBearing)) resolveBearingId(fanBearing)
      if (loadBearing && !isUnidentifiedBearingLabel(loadBearing)) resolveBearingId(loadBearing)
      const sourceRemarks = descriptiveText(valueAt(spareMotors, row, 'REMARK'))
      spareRows.push({
        'Spare Motor ID': spareMotorId,
        'Motor Tag': descriptiveText(valueAt(spareMotors, row, 'TAG NO')),
        Manufacturer: descriptiveText(valueAt(spareMotors, row, 'MANUFACTURE')),
        Model: descriptiveText(valueAt(spareMotors, row, 'TYPE')),
        Power: parseFirstNumber(valueAt(spareMotors, row, 'kW/Pole')),
        Voltage: descriptiveText(valueAt(spareMotors, row, 'VOLT')),
        Current: descriptiveText(valueAt(spareMotors, row, 'AMP. (A)')),
        RPM: parseNumber(valueAt(spareMotors, row, 'RPM')),
        'Frame Size': descriptiveText(valueAt(spareMotors, row, 'FRAME')),
        Mounting: '',
        'Shaft Dimensions': '',
        'Fan Side Bearing': fanBearing,
        'Load Side Bearing': loadBearing,
        'Storage Location': descriptiveText(valueAt(spareMotors, row, 'LOKASI')),
        'Physical Condition': '',
        'Last Inspection': '',
        'Availability Status': normalizedStatus,
        Quantity: parseNumber(valueAt(spareMotors, row, 'QTY')) ?? '',
        Area: descriptiveText(valueAt(spareMotors, row, 'AREA')),
        'Source Status': sourceStatus,
        Remarks: sourceRemarks,
      })
    }
  }
  data.Equipment_Master = equipmentRows
  data.Bearing_Master = bearingRows
  data.Bearing_Mapping = mappingRows
  data.Identification_Log = identificationRows
  data.Spare_Motor = spareRows

  const inventoryRows: DataRow[] = []
  let locationDiscrepancies = 0
  for (const item of stockById.values()) {
    const row = item.sourceRow
    const onHand = parseNumber(valueAt(stock, row, 'Stok Akhir'))
    const safetyStock = parseNumber(valueAt(stock, row, 'Safety Stock'))
    const quantityAtLocations = Array.from({ length: 6 }, (_, index) => parseNumber(valueAt(stock, row, `QTY${index + 1}`)))
    const hasLocationQuantities = quantityAtLocations.some((quantity) => quantity !== null)
    const locationTotal = quantityAtLocations.reduce<number>((sum, quantity) => sum + (quantity ?? 0), 0)
    if (onHand !== null && hasLocationQuantities && Math.abs(onHand - locationTotal) > 0.000001) locationDiscrepancies++
    inventoryRows.push({
      'Inventory ID': `INV-${String(inventoryRows.length + 1).padStart(4, '0')}`,
      'Bearing ID': item.id,
      'Quantity On Hand': onHand ?? '',
      'Quantity Reserved': '',
      'Quantity On Order': '',
      'Storage Location': stockLocation(row, stock),
      'Minimum Stock': '',
      'Safety Stock': safetyStock ?? '',
      'Reorder Point': '',
      'Maximum Stock': '',
      'Last Updated': '',
    })
    if (safetyStock !== null) {
      data.Safety_Stock_Analysis?.push({
        'Analysis ID': `SSA-${String((data.Safety_Stock_Analysis ?? []).length + 1).padStart(4, '0')}`,
        'Bearing ID': item.id,
        'Analysis Period': '',
        'Service Level': '',
        'Demand Method': 'Imported source value',
        'Average Demand': '',
        'Demand Standard Deviation': '',
        'Lead Time': '',
        'Lead Time Standard Deviation': '',
        'Forecast Demand During Lead Time': '',
        'Safety Stock': safetyStock,
        'Reorder Point': '',
        'Maximum Stock': '',
        'Calculation Notes': 'Safety stock imported from the bearing-stock workbook.',
      })
    }
  }
  data.Inventory = inventoryRows

  const stockByIdKey = new Map([...stockById.values()].map((item) => [item.id.toLowerCase(), item]))
  const transactionRows: DataRow[] = []
  const stockGrid = (() => {
    for (const source of workbooks) {
      const sheet = source.workbook.Sheets[stock.sheetName]
      if (sheet) return XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: false, blankrows: false })
    }
    return []
  })()
  for (let start = 0; start < stock.headers.length - 5; start += 1) {
    const groupHeaders = stock.headers.slice(start, start + 6).map(normalizeHeader)
    if (groupHeaders.join('|') !== 'tgl|kodebarang|namabarang|jumlah|satuan|keterangan') continue
    const title = text(stockGrid[0]?.[start]).toLowerCase()
    const transactionType = title.includes('masuk') ? 'Stock In' : title.includes('keluar') ? 'Stock Out' : ''
    if (!transactionType) continue
    for (const row of stock.rows) {
      const sourceCode = text(row[start + 1])
      const quantity = parseNumber(row[start + 3])
      const transactionDate = parseDate(row[start])
      if (isPlaceholder(sourceCode) || quantity === null || !transactionDate) continue
      const stockItem = stockByIdKey.get(sourceCode.toLowerCase())
      if (!stockItem) continue
      const transactionId = `TXN-${String(transactionRows.length + 1).padStart(4, '0')}`
      transactionRows.push({
        'Transaction ID': transactionId,
        'Item Type': 'Bearing',
        'Bearing ID': stockItem.id,
        'Spare Motor ID': '',
        'Transaction Type': transactionType,
        Quantity: quantity,
        'Work Order ID': '',
        'Transaction Date': transactionDate,
        'Storage Location': stockLocation(stockItem.sourceRow, stock),
        'Authorized By': '',
        Remarks: text(row[start + 5]),
      })
    }
  }
  data.Stock_Transactions = transactionRows

  const scheduleRows: DataRow[] = []
  const historyRows: DataRow[] = []
  let repeatedOverhaulMarkers = 0
  let demolishedCount = 0
  let gradeClassConflictCount = 0
  for (const [tagKey, row] of scheduleByTag) {
    const equipmentId = equipmentIdByTag.get(tagKey)
    const sourceTag = text(valueAt(overhauls, row, 'Tag No.'))
    const lastYear = parseYear(valueAt(overhauls, row, 'Last Execute'))
    const nextYear = parseYear(valueAt(overhauls, row, 'Next Execute'))
    const cycle = text(valueAt(overhauls, row, 'Cycle'))
    const sourceOverhaulClass = normalizeOverhaulClass(valueAt(overhauls, row, 'Daily/SDM'))
    const gradeClass = overhaulClassFromMotorGrade(equipmentId ? motorGradeByEquipmentId.get(equipmentId) : '')
    const overhaulClass = gradeClass || 'Grade review'
    if (gradeClass && ['Daily', 'SDM', 'SDM/Daily'].includes(sourceOverhaulClass) && gradeClass !== sourceOverhaulClass) {
      gradeClassConflictCount++
    }
    const maintenanceStrategy = descriptiveText(valueAt(overhauls, row, 'Maintenance Strategy'))
    if (lastYear || nextYear || !isPlaceholder(cycle)) {
      const demolished = isDemolished(valueAt(overhauls, row, 'Remarks'))
      if (demolished) demolishedCount++
      scheduleRows.push({
        'Schedule ID': `OVH-${String(scheduleRows.length + 1).padStart(4, '0')}`,
        'Equipment ID': equipmentId ?? '',
        'Source Equipment Tag': sourceTag,
        'Source Area': descriptiveText(valueAt(overhauls, row, 'Area')),
        'Source Equipment Type': descriptiveText(valueAt(overhauls, row, 'Type')),
        'Source Remarks': descriptiveText(valueAt(overhauls, row, 'Remarks')),
        'Last Overhaul Date': '',
        'Overhaul Interval': '',
        'Next Overhaul Date': '',
        'Planned Shutdown': '',
        'Schedule Status': demolished ? 'Cancelled' : '',
        'Last Overhaul Year': lastYear,
        'Next Overhaul Year': nextYear,
        'Source Cycle': cycle,
        'Overhaul Class': overhaulClass,
        'Source Overhaul Class': sourceOverhaulClass,
        'Maintenance Strategy': maintenanceStrategy,
        'Tracked History Years': trackedHistoryYears,
      })
    }
  }

  const seenHistoryEvents = new Set<string>()
  for (const [tagKey, rows] of overhaulRowsByTag) {
    const equipmentId = equipmentIdByTag.get(tagKey) ?? ''
    const selectedSchedule = scheduleByTag.get(tagKey) ?? rows[0]
    const sourceTag = text(valueAt(overhauls, selectedSchedule, 'Tag No.'))
    const events: Array<{ year: string; overhaulClass: string; marker: string }> = []
    for (const row of rows) {
      for (const { index, year } of yearColumns) {
        const marker = text(row[index])
        if (!isYearColumnMarker(marker) || events.some((event) => event.year === year)) continue
        events.push({ year, overhaulClass: normalizeOverhaulClass(valueAt(overhauls, row, 'Daily/SDM')), marker })
      }
      for (const [index, header] of yearColumns.length ? [] : overhauls.headers.entries()) {
        const match = header.match(/^(SDM|Daily)\s+((?:19|20|21)\d{2})$/i)
        if (!match) continue
        const marker = text(row[index])
        if (!isCompletedOverhaulMarker(marker)) continue
        const year = match[2]
        const overhaulClass = match[1].toLowerCase() === 'daily' ? 'Daily' : 'SDM'
        const eventKey = `${tagKey}|${year}|${overhaulClass}`
        if (seenHistoryEvents.has(eventKey)) continue
        seenHistoryEvents.add(eventKey)
        if (marker.replace(/\s/g, '').length > 1) repeatedOverhaulMarkers++
        events.push({ year, overhaulClass, marker })
      }
    }

    const lastYear = parseYear(valueAt(overhauls, selectedSchedule, 'Last Execute'))
    if (lastYear && !events.some((event) => event.year === lastYear)) {
      events.push({
        year: lastYear,
        overhaulClass: normalizeOverhaulClass(valueAt(overhauls, selectedSchedule, 'Daily/SDM')),
        marker: 'Last Execute',
      })
    }
    for (const event of events) {
      historyRows.push({
        'History ID': `HIS-${String(historyRows.length + 1).padStart(4, '0')}`,
        'Equipment ID': equipmentId,
        'Maintenance Category': maintenanceCategory(event.overhaulClass),
        'Maintenance Type': 'Overhaul',
        'Maintenance Date': '',
        'Bearing Code': '',
        'Quantity Replaced': '',
        'Work Order ID': '',
        Remarks: event.marker === 'Last Execute'
          ? `Last execution recorded for year ${event.year}; no yearly tracker mark was available.`
          : `Source tracker mark "${event.marker}" in ${yearColumns.length ? '' : `${event.overhaulClass} `}${event.year}; counted as one overhaul event.`,
        'Maintenance Year': event.year,
        'Source Equipment Tag': sourceTag,
        'History Source': event.marker === 'Last Execute' ? 'Last Execute' : 'Yearly Tracker',
      })
    }
  }
  data.Overhaul_Schedule = scheduleRows
  data.Maintenance_History = historyRows

  const ambiguousLabels = ambiguousBearingCodes.size
  const unlinkedScheduleCount = scheduleRows.filter((row) => !row['Equipment ID']).length
  const gradeReviewCount = scheduleRows.filter((row) => row['Equipment ID'] && row['Overhaul Class'] === 'Grade review').length
  const warnings = [
    'Equipment counts use unique tags from the motor database; the source does not provide a consistent active/in-service flag to confirm the operating motor population.',
    ...(allMotorRows.length > motorRows.length ? [`${equipmentNumbers.size - motorsByTag.size} motors in area ${excludedAreas.join(', ')} were left out.`] : []),
    ...(duplicateMotorTagRows ? [`${duplicateMotorTagRows} duplicate motor-database rows were consolidated by equipment tag.`] : []),
    ...(ambiguousScheduleTagCount ? [`${ambiguousScheduleTagCount} overhaul tags were not linked because punctuation-insensitive tag matching had multiple motor candidates.`] : []),
    ...(unlinkedScheduleCount ? [`${unlinkedScheduleCount} overhaul records have tags not found in the motor database; they remain in the overhaul register without an equipment link.`] : []),
    ...(gradeClassConflictCount ? [`${gradeClassConflictCount} overhaul classes differ from the grade rule; Motor Grade was used (A/1A/2A = SDM, B/C/D variants = Daily). The tracker label remains in Source Overhaul Class for review.`] : []),
    ...(gradeReviewCount ? [`${gradeReviewCount} schedules have a missing or unsupported Motor Grade and are left as Grade review until classified.`] : []),
    ...(demolishedCount ? [`${demolishedCount} motors are marked as demolished in the overhaul tracker. Their schedules are closed, so they need no bearings.`] : []),
    ...(repeatedOverhaulMarkers ? [`${repeatedOverhaulMarkers} repeated yearly tracker marks (for example, "vv") were counted as one overhaul event each; the source does not define them as multiple replacements.`] : []),
    ...(historyRows.length ? [`Imported ${historyRows.length} year-based overhaul events from explicit yearly tracker marks or Last Execute fallback; no exact dates or bearing quantities were invented.`] : []),
    ...(reviewedBearingCodes.size ? [`${reviewedBearingCodes.size} bearing labels need review before being linked to stock; ${ambiguousLabels} are ambiguous.`] : []),
    ...(locationDiscrepancies ? [`${locationDiscrepancies} stock totals differ from the sum of listed storage locations.`] : []),
    ...(unknownSpareStatusCount ? [`${unknownSpareStatusCount} spare-motor availability statuses were kept as source labels and not interpreted.`] : []),
  ]
  return {
    data,
    summary: `Imported ${equipmentRows.length} equipment records, ${stockById.size} stock items, ${scheduleRows.length} overhaul schedules, ${transactionRows.length} stock movements, and ${spareRows.length} spare motors.`,
    warnings,
  }
}
