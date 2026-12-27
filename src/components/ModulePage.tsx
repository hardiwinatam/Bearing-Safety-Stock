import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowDownToLine, ArrowLeftRight, Check, Download, FileSpreadsheet, PackageMinus, Plus, Trash2, Undo2, X } from 'lucide-react'
import { useWorkspace } from '../context/useWorkspace'
import { columnsBySheet, idColumnBySheet } from '../data/sheets'
import { formatBearingList, isOverhaul, parseBearingList, type BearingListItem } from '../lib/bearingList'
import { isInductionMotor, overhaulClassFromMotorGrade } from '../lib/equipment'
import { findScheduleForOrder, issuedForOrder } from '../lib/safetyStock'
import { validateRows, validateWorkOrderRename } from '../lib/validation'
import { localDateValue, sameRow } from '../lib/values'
import { addBearing, addSpareMotor, bearingItems, bearingName, equipmentItems, spareItems, spareName, type NewItem, type PickItem } from '../lib/items'
import { newRecordId } from '../lib/recordId'
import { reconcileStockTransaction } from '../lib/inventory'
import { availableCompatibleSpareMotors, completeWorkOrder, getWorkOrderBearingDemand, missingForOrder, orderBearings, syncOrderStock, undoWorkOrderCompletion } from '../lib/workOrders'
import { cleanInitials, nextWorkOrderId, readInitials, rememberInitials } from '../lib/workOrderId'
import { ListFilters } from './ListFilters'
import { allAreas, areaFinder, isAreaOfUse } from '../lib/areas'
import { filterList } from '../lib/listFilter'
import { allClasses, classFinder } from '../lib/overhaulClasses'
import { SearchField, SearchNotice } from './SearchField'
import { usePageState } from '../lib/usePageState'
import { BearingListEditor } from './BearingListEditor'
import { describeEdit, describeRecord, recordedAt, recordedBy } from '../lib/changeLog'
import { newestFirst, olderImportedRows, recentPages } from '../lib/recentRows'
import { ItemPicker } from './ItemPicker'
import { SafetyStockPanel } from './SafetyStockPanel'
import type { DataRow, SheetDefinition } from '../types'

/** Sent along with a link to the work orders page, to open an order or start a new one there. */
export type OrderRequest = { openOrder: string } | { newOrderDate: string; equipmentId?: string }

const emptyRows: DataRow[] = []
const numericColumns = new Set([
  'Power Rating (kW)', 'Power', 'RPM', 'Lead Time', 'MOQ', 'Packaging Quantity',
  'Bore (mm)', 'Outer Diameter (mm)', 'Width (mm)', 'Overhaul Interval',
  'Quantity per Position', 'Quantity', 'Quantity On Hand', 'Quantity Reserved',
  'Quantity On Order', 'Minimum Stock', 'Safety Stock', 'Reorder Point',
  'Maximum Stock', 'Required Quantity', 'Average Demand',
  'Demand Standard Deviation', 'Lead Time Standard Deviation',
  'Forecast Demand During Lead Time', 'Last Overhaul Year', 'Next Overhaul Year',
  'Maintenance Year',
])

const itemLabels: Record<string, string> = {
  'Equipment ID': 'Equipment / Motor', 'Bearing ID': 'Bearing Name', 'Spare Motor ID': 'Spare Name',
}

interface ModulePageProps {
  definition: SheetDefinition
  reports?: boolean
  embedded?: boolean
}

function display(value: DataRow[string]): string {
  if (value === null || value === undefined || value === '') return '—'
  return String(value)
}

function defaultMaintenanceCategory(equipment: DataRow | undefined): string {
  const overhaulClass = overhaulClassFromMotorGrade(equipment?.['Motor Grade'])
  if (overhaulClass === 'SDM') return 'Shutdown Maintenance (SDM)'
  if (overhaulClass === 'Daily') return 'Daily Planned Maintenance'
  return ''
}

function maintenanceCategoryOptions(equipment: DataRow | undefined): string[] {
  const overhaulClass = overhaulClassFromMotorGrade(equipment?.['Motor Grade'])
  if (overhaulClass === 'SDM') return ['Shutdown Maintenance (SDM)']
  if (overhaulClass === 'Daily') return ['Daily Planned Maintenance', 'Daily Unplanned Maintenance']
  return ['Shutdown Maintenance (SDM)', 'Daily Planned Maintenance', 'Daily Unplanned Maintenance']
}

function inputType(column: string): 'date' | 'number' | 'text' {
  if (column.includes('Date')) return 'date'
  return numericColumns.has(column) ? 'number' : 'text'
}

function optionsFor(column: string): string[] | null {
  const options: Record<string, string[]> = {
    'Transaction Type': ['Stock In', 'Stock Out', 'Reservation', 'Release Reservation', 'Stock Adjustment'],
    'Item Type': ['Bearing', 'Spare Motor'],
    'Maintenance Category': ['Shutdown Maintenance (SDM)', 'Daily Planned Maintenance', 'Daily Unplanned Maintenance'],
    'Maintenance Type': ['Overhaul', 'Inspection', 'Repair', 'Replacement'],
    'Overhaul Class': ['Daily', 'SDM', 'Grade review', 'SDM/Daily', 'Unclassified'],
    'Source Overhaul Class': ['Daily', 'SDM', 'SDM/Daily', 'Unclassified'],
    'Maintenance Strategy': ['PM', 'CBM', 'BM'],
    'Equipment Type': ['Induction Motor', 'Cyclo', 'Biere', 'Gearbox', 'Other'],
    'Bearing Position': ['DE', 'NDE', 'Load Side', 'Fan Side'],
    'Verification Status': ['Pending', 'Verified', 'Rejected'],
    'Approval Status': ['Pending', 'Approved', 'Rejected'],
    'Identification Status': ['Unidentified', 'Identified'],
    'Availability Status': ['Available', 'Reserved', 'Installed / In Service', 'Under Repair', 'Unavailable'],
    'Maintenance Status': ['Planned', 'In Progress', 'Completed', 'Cancelled'],
    'Schedule Status': ['Planned', 'In Progress', 'Completed', 'Cancelled'],
    Criticality: ['A', 'B', 'C'],
    'Operating Status': ['In Service', 'Standby', 'Out of Service', 'Demolished'],
    'Operational Suitability': ['Pending assessment', 'Suitable', 'Not suitable'],
  }
  if (column.endsWith('Compatible')) return ['Pending', 'Yes', 'No']
  return options[column] ?? null
}

function quantityText(items: BearingListItem[], codes: Map<string, string>): string {
  return items.map((item) => `${item.quantity} × ${codes.get(item.bearingId) || item.bearingId}`).join('; ')
}

const isOpenOrder = (order: DataRow): boolean =>
  !['completed', 'cancelled'].includes(String(order['Maintenance Status'] ?? '').toLowerCase())

function bearingListText(order: DataRow, codes: Map<string, string>): string {
  const { items, error } = parseBearingList(order['Bearing List'])
  if (error) return String(order['Bearing List'])
  if (!items) return isOverhaul(order) ? 'Motor list' : 'No bearings'
  return quantityText(items, codes) || 'No bearings'
}

function matchesSearch(row: DataRow, query: string, itemNames: Record<string, Map<string, string>>): boolean {
  const wanted = query.trim().toLowerCase()
  return Object.entries(row).some(([column, cell]) =>
    String(cell ?? '').toLowerCase().includes(wanted)
    || itemNames[column]?.get(String(cell ?? ''))?.toLowerCase().includes(wanted))
}

function makeRecord(columns: string[], idColumn: string, id: string): DataRow {
  const todayColumns = ['Transaction Date', 'Last Updated']
  return Object.fromEntries(columns.map((column) => {
    if (column === idColumn) return [column, id]
    if (column === 'Item Type') return [column, 'Bearing']
    if (column === 'Verification Status' || column === 'Approval Status') return [column, 'Pending']
    if (column === 'Identification Status') return [column, 'Unidentified']
    if (column === 'Availability Status') return [column, 'Available']
    if (column === 'Maintenance Status' || column === 'Schedule Status') return [column, 'Planned']
    if (column === 'Quantity per Position' || column === 'Required Quantity' || column === 'Quantity') return [column, 1]
    if (column === 'Quantity On Hand' || column === 'Quantity Reserved' || column === 'Quantity On Order') return [column, 0]
    if (todayColumns.includes(column)) return [column, localDateValue()]
    return [column, '']
  }))
}

export function ModulePage({ definition, reports = false, embedded = false }: ModulePageProps) {
  const { data, setSheetRows, setSheetsRows, markExported, dirty, persistenceError, account } = useWorkspace()
  // Someone without an account types their initials.
  const [initials, setInitials] = useState(readInitials)
  const userId = account || initials
  const [editing, setEditing] = useState<DataRow | null>(null)
  const [form, setForm] = useState<DataRow>({})
  const [completingWorkOrder, setCompletingWorkOrder] = useState<DataRow | null>(null)
  const [completionDate, setCompletionDate] = useState('')
  const [completionCategory, setCompletionCategory] = useState('')
  const [completionRemarks, setCompletionRemarks] = useState('')
  const [completionSpareMotorId, setCompletionSpareMotorId] = useState('')
  const [completionSpareMotorQuantity, setCompletionSpareMotorQuantity] = useState(1)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const sheetName = reports ? 'Equipment_Master' : definition.name
  const pageName = reports ? 'reports' : sheetName
  const [query, setQuery] = usePageState(`${pageName}:search`, '')
  const [savedArea, setArea] = usePageState(`${pageName}:area`, allAreas)
  const [savedClass, setOverhaulClass] = usePageState(`${pageName}:class`, allClasses)
  const [showSourceRegister, setShowSourceRegister] = usePageState(`${pageName}:source`, false)
  const [savedTarget, setTargetEquipment] = usePageState(`${pageName}:target`, 'All equipment')
  const [showOlder, setShowOlder] = usePageState(`${pageName}:older`, false)
  const rows = data[sheetName] ?? emptyRows
  // The remembered motor may have been deleted since.
  const targetEquipment = (data.Equipment_Master ?? []).some((equipment) => String(equipment['Equipment ID']) === savedTarget)
    ? savedTarget
    : 'All equipment'
  const columns = columnsBySheet[sheetName as keyof typeof columnsBySheet] ?? []
  const idColumn = idColumnBySheet[sheetName as keyof typeof idColumnBySheet]
  // Only the app reads this column, when a completion is undone.
  const visibleColumns = columns.filter((column) => !['Before Completion', recordedAt, recordedBy].includes(column))
    // The time belongs next to the date.
    .flatMap((column) => columns.includes(recordedAt) && ['Transaction Date', 'Maintenance Date'].includes(column) ? [column, recordedAt, recordedBy] : [column])
  const shownColumns = sheetName !== 'Work_Orders' ? visibleColumns : [
    'Work Order ID', 'Equipment ID', 'Bearing List', recordedBy,
    // The bearing list replaced the required bearing, which only older orders still have.
    ...visibleColumns.filter((column) => !['Work Order ID', 'Equipment ID', 'Bearing List'].includes(column)
      && (!['Required Bearing', 'Required Quantity'].includes(column) || rows.some((row) => String(row[column] ?? '').trim()))),
  ]
  const olderRows = useMemo(() => olderImportedRows(sheetName, rows), [rows, sheetName])
  /** The rows that belong on this page, in the order that it shows them. */
  const pageRows = useMemo(() =>
    newestFirst(sheetName, showOlder || !olderRows.size ? rows : rows.filter((row) => !olderRows.has(row))),
  [rows, sheetName, showOlder, olderRows])
  const itemNames = useMemo<Record<string, Map<string, string>>>(() => ({
    ...(sheetName === 'Bearing_Master' ? {} : { 'Bearing ID': new Map((data.Bearing_Master ?? []).map((row) => [String(row['Bearing ID'] ?? ''), bearingName(row)])) }),
    ...(sheetName === 'Spare_Motor' ? {} : { 'Spare Motor ID': new Map((data.Spare_Motor ?? []).map((row) => [String(row['Spare Motor ID'] ?? ''), spareName(row)])) }),
    ...(sheetName === 'Equipment_Master' ? {} : { 'Equipment ID': new Map((data.Equipment_Master ?? []).map((row) => [String(row['Equipment ID'] ?? ''), String(row['Equipment Tag'] || row['Equipment ID'] || '')])) }),
  }), [data.Bearing_Master, data.Spare_Motor, data.Equipment_Master, sheetName])
  const areasOf = useMemo(() => areaFinder(data, sheetName), [data, sheetName])
  const classesOf = useMemo(() => classFinder(data, sheetName), [data, sheetName])
  const foundRows = useMemo(
    () => pageRows.filter((row) => matchesSearch(row, query, itemNames)),
    [pageRows, query, itemNames],
  )
  const filter = useMemo(
    () => filterList({ all: pageRows, found: foundRows, areasOf, classesOf, area: savedArea, overhaulClass: savedClass }),
    [pageRows, foundRows, areasOf, classesOf, savedArea, savedClass],
  )
  const visibleRows = filter.shown
  const isFiltered = Boolean(query) || filter.area !== allAreas || filter.overhaulClass !== allClasses
  const pageTitle = reports ? 'Reports & exports' : definition.label
  const pageDescription = reports
    ? 'Export a complete Excel workbook or download the current dataset as a CSV report.'
    : sheetName === 'Safety_Stock_Analysis'
      ? 'Plan bearing stock from motor specifications, overhaul history, inventory, and shutdown timing.'
      : sheetName === 'Work_Orders'
        ? 'Select an induction motor, then check its bearings. You can remove bearings or add others.'
      : definition.description
  const completionDemand = completingWorkOrder
    ? getWorkOrderBearingDemand(data, completingWorkOrder)
    : null
  const completionSpareMotors = completingWorkOrder
    ? availableCompatibleSpareMotors(data, String(completingWorkOrder['Equipment ID'] ?? ''))
    : []
  const completionEquipment = completingWorkOrder
    ? data.Equipment_Master?.find((row) => String(row['Equipment ID'] ?? '') === String(completingWorkOrder['Equipment ID'] ?? ''))
    : undefined
  const completionCategoryOptions = maintenanceCategoryOptions(completionEquipment)
  const selectedCompletionSpareMotor = completionSpareMotors.find((motor) =>
    String(motor['Spare Motor ID'] ?? '') === completionSpareMotorId,
  )
  // A stock transaction is about one bearing or one spare motor, never both.
  const hiddenItemColumn = sheetName !== 'Stock_Transactions' ? ''
    : form['Item Type'] === 'Spare Motor' || (!form['Item Type'] && form['Spare Motor ID']) ? 'Bearing ID' : 'Spare Motor ID'
  const formColumns = sheetName === 'Work_Orders' && !editing
    ? columns.filter((column) => ['Work Order ID', 'Equipment ID', 'Maintenance Category', 'Maintenance Type', 'Planned Date', 'Remarks'].includes(column))
    : columns.filter((column) => column !== hiddenItemColumn && !['Received From Order', 'Bearing List', 'Before Completion', recordedAt, recordedBy].includes(column)
      // The bearing list replaced these two. They are shown only for older orders that use them.
      && (!['Required Bearing', 'Required Quantity'].includes(column) || sheetName !== 'Work_Orders' || Boolean(form[column])))
  const isFormOpen = Object.keys(form).length > 0
  const showBearingList = sheetName === 'Work_Orders' && Boolean(form['Maintenance Type']) && isOpenOrder(form)
    && isInductionMotor((data.Equipment_Master ?? []).find((row) => row['Equipment ID'] === form['Equipment ID'])?.['Equipment Type'])
  const takenFor = (order: DataRow | null): Map<string, number> => new Map((data.Inventory ?? []).map((row) => {
    const bearingId = String(row['Bearing ID'] ?? '').trim()
    return [bearingId, issuedForOrder(data.Stock_Transactions ?? [], String(order?.['Work Order ID'] ?? '').trim(), bearingId)]
  }))
  const bearingCodes = useMemo(() => new Map((data.Bearing_Master ?? [])
    .map((row) => [String(row['Bearing ID'] ?? ''), String(row['Bearing Code'] ?? '')])), [data.Bearing_Master])
  const approvedRecommendations = (data.Spare_Compatibility ?? []).filter((compatibility) =>
    String(compatibility['Approval Status'] ?? '').toLowerCase() === 'approved'
    && String(compatibility['Operational Suitability'] ?? '').toLowerCase() === 'suitable'
    && ['Voltage Compatible', 'Frequency Compatible', 'RPM Compatible', 'Frame Compatible', 'Mounting Compatible', 'Shaft Compatible', 'Electrical Compatible']
      .every((column) => String(compatibility[column] ?? '').toLowerCase() === 'yes')
    && (targetEquipment === 'All equipment' || String(compatibility['Equipment ID'] ?? '') === targetEquipment),
  ).map((compatibility) => ({
    compatibility,
    motor: (data.Spare_Motor ?? []).find((item) => String(item['Spare Motor ID'] ?? '') === String(compatibility['Spare Motor ID'] ?? '')),
    equipment: (data.Equipment_Master ?? []).find((item) => String(item['Equipment ID'] ?? '') === String(compatibility['Equipment ID'] ?? '')),
  })).filter((item) => String(item.motor?.['Availability Status'] ?? '').toLowerCase() === 'available')

  function linkedOptions(column: string): string[] | null {
    if (column === 'Maintenance Category' && sheetName === 'Work_Orders' && !editing) {
      const equipment = (data.Equipment_Master ?? []).find((row) =>
        String(row['Equipment ID'] ?? '') === String(form['Equipment ID'] ?? ''),
      )
      return maintenanceCategoryOptions(equipment)
    }
    if (column === 'Equipment Type') {
      return [...new Set([
        ...(optionsFor(column) ?? []),
        ...(data.Equipment_Master ?? []).map((item) => String(item['Equipment Type'] ?? '')).filter(Boolean),
        String(form[column] ?? ''),
      ].filter(Boolean))]
    }
    if (column === 'Schedule ID' && sheetName === 'Work_Orders') {
      return ['', ...(data.Overhaul_Schedule ?? [])
        .filter((item) => String(item['Equipment ID'] ?? '') === String(form['Equipment ID'] ?? ''))
        .map((item) => String(item['Schedule ID'] ?? ''))
        .filter(Boolean)]
    }
    if (column === 'Maintenance Type' && sheetName === 'Work_Orders') {
      return [...new Set([...(optionsFor(column) ?? []), String(form[column] ?? '')].filter(Boolean))]
    }
    if (column === 'Maintenance Status' && sheetName === 'Work_Orders') {
      // A completed order is opened again with Undo completion, so that its history goes too.
      return String(editing?.[column] ?? '').toLowerCase() === 'completed' ? ['Completed'] : ['Planned', 'In Progress', 'Cancelled']
    }
    return optionsFor(column)
  }

  /** Fields that are chosen by name. Their ID columns belong to another sheet. */
  const pickers = useMemo<Record<string, { noun: string; items: PickItem[]; add: boolean }>>(() => {
    if (!isFormOpen) return {}
    const linkedColumns = columnsBySheet[sheetName as keyof typeof columnsBySheet] ?? []
    const result: Record<string, { noun: string; items: PickItem[]; add: boolean }> = {}
    if (linkedColumns.includes('Equipment ID') && sheetName !== 'Equipment_Master') {
      result['Equipment ID'] = { noun: 'motor', items: equipmentItems(data, sheetName === 'Work_Orders' && !editing), add: false }
    }
    if (linkedColumns.includes('Bearing ID') && sheetName !== 'Bearing_Master') {
      const scope = sheetName === 'Stock_Transactions' ? 'stocked' : sheetName === 'Inventory' ? 'catalog' : 'all'
      result['Bearing ID'] = { noun: 'bearing', items: bearingItems(data, scope), add: true }
    }
    if (linkedColumns.includes('Spare Motor ID') && sheetName !== 'Spare_Motor') {
      result['Spare Motor ID'] = { noun: 'spare motor', items: spareItems(data), add: true }
    }
    return result
  }, [isFormOpen, data, editing, sheetName])

  function pickItem(column: string, id: string) {
    setForm((current) => ({
      ...current,
      [column]: id,
      ...(sheetName === 'Work_Orders' && column === 'Equipment ID' ? { 'Bearing List': '' } : {}),
      ...(sheetName === 'Work_Orders' && column === 'Equipment ID' && !editing
        ? { 'Maintenance Category': defaultMaintenanceCategory(data.Equipment_Master?.find((row) => String(row['Equipment ID'] ?? '') === id)) }
        : {}),
    }))
  }

  /** Saves a new bearing or spare motor right away and chooses it in the open form. */
  function addItem(column: string, item: NewItem): string {
    const isBearing = column === 'Bearing ID'
    const result = isBearing ? addBearing(data, item, sheetName !== 'Inventory') : addSpareMotor(data, item)
    if (!result.updates) return result.error
    setSheetsRows(result.updates, `${isBearing ? 'Bearing' : 'Spare motor'} “${item.name.trim()}” added`)
    pickItem(column, result.id)
    return ''
  }

  function changeInitials(value: string) {
    const next = cleanInitials(value)
    setInitials(next)
    rememberInitials(next)
    setForm((current) => {
      // A number that someone typed, such as an official MCCI number, stays as it is.
      const isAutomatic = !current['Work Order ID'] || current['Work Order ID'] === nextWorkOrderId(data, initials)
      return isAutomatic ? { ...current, 'Work Order ID': nextWorkOrderId(data, next) } : current
    })
  }

  function openCreate(plannedDate = '') {
    setEditing(null)
    const newForm = makeRecord(columns, idColumn, newRecordId(sheetName, new Set(rows.map((row) => String(row[idColumn] ?? '')))))
    if (sheetName === 'Work_Orders') {
      newForm['Work Order ID'] = nextWorkOrderId(data, userId)
      newForm['Maintenance Type'] = 'Overhaul'
      newForm['Maintenance Status'] = 'Planned'
      newForm['Maintenance Category'] = ''
      newForm['Planned Date'] = plannedDate
      newForm['Required Bearing'] = ''
      newForm['Required Quantity'] = ''
    }
    if (columns.includes('Identified By')) newForm['Identified By'] = userId
    setForm(newForm)
    setError('')
    setSuccess('')
  }

  /** Writes out the bearings of an open order, in place of a blank list or the older single bearing. */
  function withBearingList(order: DataRow): DataRow {
    const { items, error: issue } = orderBearings(data, order)
    return issue || !isOpenOrder(order) ? order
      : { ...order, 'Bearing List': formatBearingList(items), 'Required Bearing': '', 'Required Quantity': '' }
  }

  function orderStockText(order: DataRow): string {
    const missing = missingForOrder(data, order)
    const list = bearingListText(isOpenOrder(order) ? withBearingList(order) : order, bearingCodes)
    return missing.length ? `${list} (not taken from stock yet: ${quantityText(missing, bearingCodes)})` : list
  }

  /** Says what an order took out of stock and what is still missing. */
  function stockMessage(order: DataRow, short: BearingListItem[]): string {
    if (String(order['Maintenance Status'] ?? '').toLowerCase() === 'cancelled') return 'Its bearings are back in stock.'
    const wanted = orderBearings(data, order).items
    const taken = wanted.map((item) => ({ ...item, quantity: item.quantity - (short.find((other) => other.bearingId === item.bearingId)?.quantity ?? 0) }))
      .filter((item) => item.quantity > 0)
    return [
      taken.length ? `Taken from stock for this order: ${quantityText(taken, bearingCodes)}.` : 'No bearings were taken out of stock.',
      short.length ? `Not enough stock for ${quantityText(short, bearingCodes)}. After you record its Stock In, choose Take from stock on the work order.` : '',
    ].filter(Boolean).join(' ')
  }

  function takeFromStock(order: DataRow) {
    const next = withBearingList(order)
    const result = syncOrderStock(data, order, next)
    if (result.error || !result.updates) {
      setError(result.error || 'Unable to take these bearings out of stock.')
      return
    }
    setError('')
    if (Object.keys(result.updates).length) {
      setSheetsRows({ ...result.updates, Work_Orders: rows.map((row) => row === order ? next : row) }, `Work orders: bearings taken from stock for ${describeRecord(data, sheetName, order, String(order[idColumn]))}`)
    }
    setSuccess(stockMessage(next, result.short))
  }

  function openEdit(row: DataRow) {
    setEditing(row)
    setForm({
      ...row,
      ...(sheetName === 'Stock_Transactions' && !row['Item Type']
        ? { 'Item Type': row['Spare Motor ID'] ? 'Spare Motor' : 'Bearing' }
        : {}),
      ...(sheetName === 'Work_Orders' ? withBearingList(row) : {}),
    })
    setError('')
    setSuccess('')
  }

  const location = useLocation()
  const navigate = useNavigate()
  const request = sheetName === 'Work_Orders' ? location.state as OrderRequest | null : null
  const [handledRequest, setHandledRequest] = useState<OrderRequest | null>(null)
  if (request && request !== handledRequest) {
    setHandledRequest(request)
    if ('newOrderDate' in request) {
      openCreate(request.newOrderDate)
      if (request.equipmentId) pickItem('Equipment ID', request.equipmentId)
    } else {
      const order = rows.find((row) => String(row[idColumn] ?? '') === request.openOrder)
      if (order) openEdit(order)
    }
  }
  useEffect(() => {
    // Forgotten right away, so that a refresh or an undo does not open the form again.
    if (request) void navigate(location.pathname, { replace: true, state: null })
  }, [request, navigate, location.pathname])

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (editing && !rows.includes(editing)) {
      const current = rows.find((row) => row[idColumn] === editing[idColumn])
      if (!sameRow(current, editing)) {
        setError('Someone else changed this record while you were editing it. Close this form and open the record again to see the latest values.')
        return
      }
    }
    let record = form
    if (sheetName === 'Work_Orders' && !editing) {
      const schedule = findScheduleForOrder(form, data.Overhaul_Schedule ?? [])
      if (schedule) record = { ...form, 'Schedule ID': schedule['Schedule ID'] }
    }
    let orderStock: ReturnType<typeof syncOrderStock> | null = null
    if (sheetName === 'Work_Orders') {
      record = withBearingList(record)
      // A completed order keeps what it used.
      if (String(editing?.['Maintenance Status'] ?? '').toLowerCase() !== 'completed') orderStock = syncOrderStock(data, editing, record)
    }
    let nextRows = editing
      ? rows.map((row) => row[idColumn] === editing[idColumn] ? record : row)
      : [...rows, record]
    const issue = validateRows(sheetName, nextRows, { ...data, [sheetName]: nextRows })
    if (issue) {
      setError(issue)
      return
    }
    if (sheetName === 'Work_Orders' && editing) {
      const renameIssue = validateWorkOrderRename(String(editing[idColumn] ?? '').trim(), String(form[idColumn] ?? '').trim(), { ...data, ...orderStock?.updates } as typeof data)
      if (renameIssue) {
        setError(renameIssue)
        return
      }
    }
    if (sheetName === 'Work_Orders' && !String(form['Maintenance Category'] ?? '').trim()) {
      setError('Select the maintenance category before saving the work order.')
      return
    }
    if (!String(form[idColumn] ?? '').trim()) {
      setError(`${idColumn} is required.`)
      return
    }
    const recordText = describeRecord(data, sheetName, record, String(record[idColumn] ?? ''))
    const editText = editing ? describeEdit(data, editing, record) : ''
    const changeLabel = `${definition.label}: ${recordText} ${editing ? `edited${editText ? `: ${editText}` : ''}` : 'added'}`
    if (orderStock) {
      if (orderStock.error || !orderStock.updates) {
        setError(orderStock.error || 'Unable to take these bearings out of stock.')
        return
      }
      setSheetsRows({ ...orderStock.updates, Work_Orders: nextRows }, changeLabel)
    } else if (sheetName === 'Stock_Transactions') {
      const reconciliation = reconcileStockTransaction(data.Inventory ?? [], editing, form, data.Spare_Motor ?? [])
      if (reconciliation.error) {
        setError(reconciliation.error)
        return
      }
      const stored = reconciliation.transaction ?? form
      nextRows = nextRows.map((row) => row === record ? stored : row)
      setSheetsRows({
        Inventory: reconciliation.inventory,
        Spare_Motor: reconciliation.spareMotors,
        Stock_Transactions: nextRows,
      }, changeLabel)
    } else if (sheetName === 'Equipment_Master' && editing && form['Motor Grade'] !== editing['Motor Grade']) {
      const overhaulClass = overhaulClassFromMotorGrade(form['Motor Grade']) || 'Grade review'
      setSheetsRows({
        Equipment_Master: nextRows,
        Overhaul_Schedule: (data.Overhaul_Schedule ?? []).map((schedule) =>
          String(schedule['Equipment ID'] ?? '') === String(form['Equipment ID'] ?? '')
            ? { ...schedule, 'Overhaul Class': overhaulClass }
            : schedule),
      }, changeLabel)
    } else {
      setSheetRows(sheetName, nextRows, changeLabel)
    }
    // A search that is still on must not hide the record that was just saved.
    if (!matchesSearch(record, query, itemNames)) setQuery('')
    if (!filter.shows(record)) {
      setArea(allAreas)
      setOverhaulClass(allClasses)
    }
    setEditing(null)
    setForm({})
    setSuccess(`${editing ? 'Record updated.' : 'Record added.'}${orderStock ? ` ${stockMessage(record, orderStock.short)}` : ''}`)
  }

  function remove(row: DataRow) {
    const id = String(row[idColumn] ?? '')
    const relatedSheets: Record<string, [string, string][]> = {
      Equipment_Master: [['Bearing_Mapping', 'Equipment ID'], ['Identification_Log', 'Equipment ID'], ['Overhaul_Schedule', 'Equipment ID'], ['Work_Orders', 'Equipment ID'], ['Maintenance_History', 'Equipment ID'], ['Spare_Compatibility', 'Equipment ID']],
      Bearing_Master: [['Bearing_Mapping', 'Bearing ID'], ['Inventory', 'Bearing ID'], ['Stock_Transactions', 'Bearing ID'], ['Safety_Stock_Analysis', 'Bearing ID']],
      Inventory: [['Stock_Transactions', 'Bearing ID']],
      Work_Orders: [['Maintenance_History', 'Work Order ID'], ['Stock_Transactions', 'Work Order ID']],
      Spare_Motor: [['Stock_Transactions', 'Spare Motor ID'], ['Spare_Compatibility', 'Spare Motor ID']],
    }
    // Deleting an open or cancelled order returns its bearings; a completed one is held by its history.
    const orderStock = sheetName === 'Work_Orders' && String(row['Maintenance Status'] ?? '').toLowerCase() !== 'completed'
      ? syncOrderStock(data, row, null) : null
    if (orderStock?.error) {
      setError(orderStock.error)
      return
    }
    const remaining = { ...data, ...orderStock?.updates } as typeof data
    const dependent = (relatedSheets[sheetName] ?? []).find(([sheet, field]) => (remaining[sheet] ?? []).some((item) =>
      String(item[field] ?? '') === String(row[field] ?? id)))
    if (dependent) {
      setError(`Cannot delete ${id}: it is referenced in ${dependent[0].replaceAll('_', ' ')}.`)
      return
    }
    if (!window.confirm(`Delete record ${id}?${orderStock ? ' Its bearings go back to stock.' : ''} You can bring it back with Undo.`)) return
    const changeLabel = `${definition.label}: ${describeRecord(data, sheetName, row, id)} deleted`
    if (sheetName === 'Stock_Transactions') {
      const reconciliation = reconcileStockTransaction(data.Inventory ?? [], row, null, data.Spare_Motor ?? [])
      if (reconciliation.error) {
        setError(reconciliation.error)
        return
      }
      const nextRows = rows.filter((item) => item[idColumn] !== row[idColumn])
      setSheetsRows({
        Inventory: reconciliation.inventory,
        Spare_Motor: reconciliation.spareMotors,
        Stock_Transactions: nextRows,
      }, changeLabel)
    } else if (orderStock?.updates) {
      setSheetsRows({ ...orderStock.updates, Work_Orders: rows.filter((item) => item !== row) }, changeLabel)
    } else {
      setSheetRows(sheetName, rows.filter((item) => item[idColumn] !== row[idColumn]), changeLabel)
    }
    setSuccess(`Record ${id} deleted.${orderStock ? ' Its bearings are back in stock.' : ''}`)
    setError('')
  }

  function openCompleteWorkOrder(workOrder: DataRow) {
    const equipment = (data.Equipment_Master ?? []).find((row) =>
      String(row['Equipment ID'] ?? '') === String(workOrder['Equipment ID'] ?? ''),
    )
    const categoryOptions = maintenanceCategoryOptions(equipment)
    const storedCategory = String(workOrder['Maintenance Category'] ?? '')
    const defaultCategory = categoryOptions.includes(storedCategory)
      ? storedCategory
      : defaultMaintenanceCategory(equipment)
    setCompletingWorkOrder(workOrder)
    setCompletionDate(localDateValue())
    setCompletionCategory(defaultCategory)
    setCompletionRemarks('')
    setCompletionSpareMotorId('')
    setCompletionSpareMotorQuantity(1)
    setError('')
    setSuccess('')
  }

  function finishWorkOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!completingWorkOrder) return
    const result = completeWorkOrder(data, completingWorkOrder, {
      actualDate: completionDate,
      maintenanceCategory: completionCategory,
      remarks: completionRemarks,
      spareMotorId: completionSpareMotorId,
      spareMotorQuantity: completionSpareMotorQuantity,
    })
    if (result.error || !result.updates) {
      setError(result.error || 'Unable to complete this work order.')
      return
    }
    setSheetsRows(result.updates, `Work orders: ${describeRecord(data, sheetName, completingWorkOrder, String(completingWorkOrder['Work Order ID']))} completed`)
    setCompletingWorkOrder(null)
    setError('')
    setSuccess('Work order completed and added to the maintenance history. Its bearings are out of stock.')
  }

  function undoCompletion(workOrder: DataRow) {
    const id = String(workOrder['Work Order ID'])
    const result = undoWorkOrderCompletion(data, workOrder)
    if (result.error || !result.updates) {
      setError(result.error || 'Unable to undo this work order.')
      return
    }
    if (!window.confirm(`Undo the completion of ${id}?\n\nIts maintenance history is removed and any spare motor goes back to stock. The work order is open again, so its bearings (${bearingListText(workOrder, bearingCodes)}) stay out of stock. Cancel or delete the work order to put them back.`)) return
    setSheetsRows(result.updates, `Work orders: completion of ${describeRecord(data, sheetName, workOrder, id)} undone`)
    setError('')
    setSuccess(`Completion of ${id} undone. The work order is open again; cancel or delete it to put its bearings back in stock.`)
  }

  function exportCsv() {
    const csvRows = [columns, ...visibleRows.map((row) => columns.map((column) => row[column] ?? ''))]
    const csv = csvRows.map((line) => line.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(',')).join('\r\n')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    link.download = `${sheetName}.csv`
    link.click()
    URL.revokeObjectURL(link.href)
    setSuccess('CSV report downloaded.')
  }

  function exportXlsx() {
    void import('../lib/workbook').then(({ downloadSheet }) => {
      downloadSheet(sheetName as keyof typeof columnsBySheet, rows)
      setSuccess('Excel report downloaded.')
    }).catch((error: unknown) => setError(error instanceof Error ? error.message : 'Unable to export this sheet.'))
  }

  function exportFullWorkbook() {
    void import('../lib/workbook').then(({ downloadWorkbook }) => {
      downloadWorkbook(data)
      markExported()
      setSuccess('Complete workbook downloaded.')
    }).catch((error: unknown) => setError(error instanceof Error ? error.message : 'Unable to export the workbook.'))
  }

  return (
    <>
      {!embedded && <div className="page-heading module-heading">
        <div><div className="eyebrow">{reports ? 'DATA OUTPUT' : 'DATA MANAGEMENT'} <span className="eyebrow-line" /></div><h1>{pageTitle}</h1><p>{pageDescription}</p></div>
        <div className="heading-actions">
          {reports ? <><button className="button button-muted" onClick={exportCsv}><Download size={16} /> Export equipment CSV</button><button className="button button-primary" onClick={exportFullWorkbook}><FileSpreadsheet size={16} /> Export full workbook</button></>
            : sheetName === 'Safety_Stock_Analysis'
              ? <button className="button button-muted" onClick={() => setShowSourceRegister(!showSourceRegister)}>{showSourceRegister ? 'Hide' : 'Show'} source values & advanced inputs ({rows.length})</button>
              : <button className="button button-primary" onClick={() => openCreate()}><Plus size={16} /> {sheetName === 'Work_Orders' ? 'Add work order' : 'Add record'}</button>}
        </div>
      </div>}
      {error && <div className="inline-message inline-error" role="alert">{error}<button onClick={() => setError('')} aria-label="Dismiss"><X size={14} /></button></div>}
      {success && !persistenceError && <div className="inline-message inline-success" role="status">{success}<button onClick={() => setSuccess('')} aria-label="Dismiss"><X size={14} /></button></div>}
      {sheetName === 'Safety_Stock_Analysis' && <SafetyStockPanel />}
      {sheetName === 'Spare_Motor' && <section className="panel spare-recommendations">
        <div className="panel-heading"><div><h2>Approved compatible spare recommendations</h2><p>Only available motors with approved electrical, mechanical, and operational compatibility are listed.</p></div>
          <label className="service-level"><span>Target equipment</span><select value={targetEquipment} onChange={(event) => setTargetEquipment(event.target.value)}><option>All equipment</option>{(data.Equipment_Master ?? []).map((equipment) => <option key={String(equipment['Equipment ID'])} value={String(equipment['Equipment ID'])}>{String(equipment['Equipment ID'])} · {String(equipment['Equipment Type'] ?? '')}</option>)}</select></label>
        </div>
        <div className="table-scroll"><table className="data-table"><thead><tr><th>SPARE MOTOR</th><th>TARGET EQUIPMENT</th><th>POWER</th><th>VOLTAGE / RPM</th><th>FRAME / MOUNTING</th><th>SHAFT CHECK</th><th>APPROVED BY</th><th>AVAILABILITY</th></tr></thead><tbody>
          {approvedRecommendations.map(({ compatibility, motor, equipment }) => <tr key={String(compatibility['Compatibility ID'])}><td><strong>{String(motor?.['Motor Tag'] ?? compatibility['Spare Motor ID'])}</strong><span className="cell-muted">{String(motor?.Manufacturer ?? '')} {String(motor?.Model ?? '')}</span></td><td>{String(equipment?.['Equipment ID'] ?? '—')} · {String(equipment?.['Equipment Type'] ?? '')}</td><td>{String(motor?.Power ?? '—')} kW</td><td>{String(motor?.Voltage ?? '—')} · {String(motor?.RPM ?? '—')} RPM</td><td>{String(motor?.['Frame Size'] ?? '—')} · {String(motor?.Mounting ?? '—')}</td><td>{String(compatibility['Shaft Compatible'] ?? '—')}</td><td>{String(compatibility['Approved By'] ?? '—')}</td><td><span className="status-pill status-healthy">Available</span></td></tr>)}
          {approvedRecommendations.length === 0 && <tr><td className="empty-table" colSpan={8}>No approved compatible spare is available for this selection. Pending or incomplete assessments are not recommended.</td></tr>}
        </tbody></table></div>
      </section>}
      {reports && <section className="reports-grid">
        {Object.keys(columnsBySheet).map((name) => <article className="report-card" key={name}>
          <div className="report-icon"><FileSpreadsheet size={18} /></div><div className="report-copy"><strong>{name.replaceAll('_', ' ')}</strong><span>{(data[name] ?? []).length} records · {columnsBySheet[name as keyof typeof columnsBySheet].length} columns</span></div><button className="icon-button light" title={`Export ${name} as CSV`} onClick={() => {
            const list = data[name] ?? []
            const header = columnsBySheet[name as keyof typeof columnsBySheet]
            const content = [header, ...list.map((row) => header.map((key) => row[key] ?? ''))].map((line) => line.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(',')).join('\r\n')
            const link = document.createElement('a')
            link.href = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
            link.download = `${name}.csv`
            link.click()
            URL.revokeObjectURL(link.href)
          }}><ArrowDownToLine size={16} /></button>
        </article>)}
      </section>}
      {(sheetName !== 'Safety_Stock_Analysis' || showSourceRegister) && <section className="panel table-panel">
        <div className="table-toolbar">
          <div><h2>{reports ? 'Equipment report preview' : `${definition.label} register`}</h2><p>{visibleRows.length} of {pageRows.length} records {dirty && <span className="dirty-inline">· Not exported yet</span>}</p></div>
          <div className="table-tools"><ListFilters filter={filter} onArea={setArea} onClass={setOverhaulClass} /><SearchField value={query} onChange={setQuery} placeholder="Search records..." />{(embedded || sheetName === 'Safety_Stock_Analysis') && !reports && <button className="button button-primary button-small" onClick={() => openCreate()}><Plus size={15} /> Add record</button>}{!reports && <button className="button button-muted button-small" onClick={exportCsv}><ArrowDownToLine size={15} /> CSV</button>}{!reports && <button className="button button-muted button-small" onClick={exportXlsx}><FileSpreadsheet size={15} /> Excel</button>}</div>
        </div>
        <SearchNotice query={query} found={visibleRows.length} total={pageRows.length} noun="records" area={filter.area} overhaulClass={filter.overhaulClass} forBearings={isAreaOfUse(sheetName)} onClear={() => { setQuery(''); setArea(allAreas); setOverhaulClass(allClasses) }} />
        <div className="table-scroll"><table className="data-table register-table"><thead><tr>{shownColumns.map((column) => <th key={column}>{itemNames[column] ? itemLabels[column] : column}</th>)}{!reports && <th className="actions-heading">ACTIONS</th>}</tr></thead>
          <tbody>{visibleRows.map((row, index) => <tr key={String(row[idColumn] ?? index)}>{shownColumns.map((column) => {
            const value = sheetName === 'Work_Orders' && column === 'Bearing List'
              ? orderStockText(row)
              // Tracker records have a year but no exact date.
              : column === 'Maintenance Date' && !row[column] ? display(row['Maintenance Year'])
              : itemNames[column]?.get(String(row[column] ?? ''))
                // A tracker row that is not linked to the equipment list still says which motor it was.
                || (column === 'Equipment ID' && !row[column] ? display(row['Source Equipment Tag']) : display(row[column]))
            return <td key={column}>{column.includes('Status') ? <span className={`status-pill ${String(row[column] ?? '').toLowerCase().includes('verif') || String(row[column] ?? '').toLowerCase() === 'available' || String(row[column] ?? '').toLowerCase() === 'in service' ? 'status-healthy' : String(row[column] ?? '').toLowerCase().includes('unident') || String(row[column] ?? '').toLowerCase().includes('pending') ? 'status-warning' : 'status-neutral'}`}>{value}</span> : <span title={value}>{value}</span>}</td>
          })}{!reports && <td className="row-actions">{sheetName === 'Work_Orders' && missingForOrder(data, row).length > 0 && <button className="complete-action" onClick={() => takeFromStock(row)}><PackageMinus size={12} /> Take from stock</button>}{sheetName === 'Work_Orders' && isOpenOrder(row) && <button className="complete-action" onClick={() => openCompleteWorkOrder(row)}><Check size={12} /> Complete</button>}{sheetName === 'Work_Orders' && String(row['Maintenance Status'] ?? '').toLowerCase() === 'completed' && <button className="complete-action" onClick={() => undoCompletion(row)}><Undo2 size={12} /> Undo completion</button>}<button onClick={() => openEdit(row)}>Edit</button><button className="delete-action" onClick={() => remove(row)} aria-label={`Delete ${String(row[idColumn] ?? 'record')}`} title="Delete"><Trash2 size={14} /></button></td>}</tr>)}
          {visibleRows.length === 0 && <tr><td className="empty-table" colSpan={columns.length + (reports ? 0 : 1)}>{isFiltered ? 'No matching records found.' : 'No records yet. Add a record or import your workbook.'}</td></tr>}</tbody>
        </table></div>
        <div className="table-footer"><span>Showing <strong>{visibleRows.length}</strong> records</span>{olderRows.size > 0 && <span>{olderRows.size.toLocaleString('en-US')} {recentPages[sheetName].olderLabel} {showOlder ? 'are shown' : `are kept for ${recentPages[sheetName].keptFor}`} <button className="link-button" onClick={() => setShowOlder(!showOlder)}>{showOlder ? 'Hide' : 'Show'}</button></span>}<span>Changes are saved on this device</span></div>
      </section>}
      {!reports && <div className="module-rule"><ArrowLeftRight size={16} /><span>{sheetName === 'Work_Orders' ? 'The bearings of a work order leave stock as soon as you save it, each with a Stock Out record. Change the list with Edit and the stock follows. Cancel or delete the order to put them back. When the work is finished, choose Complete to add it to the maintenance history; the bearings are not taken again.' : sheetName === 'Overhaul_Schedule' ? 'Daily overhauls follow their year/date schedule. SDM demand stays conditional until a plant shutdown is planned; enter a year (YYYY) or exact date in Planned Shutdown.' : sheetName === 'Bearing_Mapping' ? 'Identified bearing links contribute to forecasts even while verification is pending; verify them before procurement.' : sheetName === 'Stock_Transactions' ? 'Transactions can move Bearing or Spare Motor stock in/out. Stock In is taken off the open order quantity first; use a Stock Adjustment for returned stock. Stock availability is checked before saving; signed adjustments require an Authorized By entry.' : sheetName === 'Spare_Compatibility' ? 'Spare recommendations require an approved compatibility assessment across electrical and mechanical factors.' : 'Changes stay on this device until you export the workbook.'}</span></div>}
      {editing !== null || (form && Object.keys(form).length > 0) ? (Object.keys(form).length > 0 && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) { setForm({}); setEditing(null) } }}>
        <form className="record-modal" onSubmit={save}>
          <div className="modal-header"><div><span className="eyebrow">{editing ? 'UPDATE RECORD' : sheetName === 'Work_Orders' ? 'NEW WORK ORDER' : 'NEW ENTRY'}</span><h2>{editing ? `Edit ${definition.label.toLowerCase()}` : sheetName === 'Work_Orders' ? 'Create work order' : `Add ${definition.label.toLowerCase()}`}</h2></div><button type="button" className="icon-button light" onClick={() => { setForm({}); setEditing(null) }} aria-label="Close"><X size={18} /></button></div>
          <div className="form-grid">{sheetName === 'Work_Orders' && !editing && !account && <label className="form-field">
            <span>Your initials{!form['Work Order ID'] && <i>*</i>}</span>
            <input required={!form['Work Order ID']} value={initials} onChange={(event) => changeInitials(event.target.value)} placeholder="For example KN" autoComplete="off" />
            <small className="field-hint">Used in the work order number and remembered on this device.</small>
          </label>}{formColumns.map((column) => {
            const options = linkedOptions(column)
            const required = column === idColumn
              || (sheetName === 'Work_Orders' && ['Equipment ID', 'Maintenance Category', 'Maintenance Type', 'Planned Date'].includes(column))
            const picker = pickers[column]
            if (picker) {
              return <div className="form-field" key={column}><span>{itemLabels[column]}{required && <i>*</i>}</span>
                <ItemPicker
                  label={itemLabels[column]} noun={picker.noun} items={picker.items} required={required}
                  value={String(form[column] ?? '')} onChange={(id) => pickItem(column, id)}
                  onAdd={picker.add ? (item) => addItem(column, item) : undefined} addStock={sheetName !== 'Inventory'}
                />
              </div>
            }
            return <label className={`form-field ${column === 'Remarks' ? 'wide-field' : ''}`} key={column}><span>{column}{required && <i>*</i>}</span>
              {column.toLowerCase().includes('remarks')
                ? <textarea value={String(form[column] ?? '')} onChange={(event) => setForm((current) => ({ ...current, [column]: event.target.value }))} rows={2} />
                : options
                  ? <select required={required} value={String(form[column] ?? '')} onChange={(event) => setForm((current) => ({
                    ...current,
                    [column]: event.target.value,
                    ...(sheetName === 'Stock_Transactions' && column === 'Item Type'
                      ? event.target.value === 'Bearing' ? { 'Spare Motor ID': '' } : { 'Bearing ID': '' }
                      : {}),
                  }))}>{(!String(form[column] ?? '').trim() ? ['', ...options] : options).map((option) => <option key={option} value={option}>{option || '— Select —'}</option>)}</select>
                  : <input required={required} type={inputType(column)} value={String(form[column] ?? '')} onChange={(event) => setForm((current) => ({ ...current, [column]: event.target.type === 'number' ? (event.target.value === '' ? '' : Number(event.target.value)) : event.target.value }))} placeholder={`Enter ${column.toLowerCase()}`} />}
              {sheetName === 'Work_Orders' && !editing && column === idColumn && account && <small className="field-hint">Filled in with your ID, {account}. You can type an official number over it.</small>}
            </label>
          })}</div>
          {showBearingList && <BearingListEditor
            key={String(form['Equipment ID'])}
            data={data}
            onAddBearing={setSheetsRows}
            overhaul={isOverhaul(form)}
            taken={takenFor(editing)}
            equipmentId={String(form['Equipment ID'])}
            value={String(form['Bearing List'] ?? '')}
            onChange={(list) => setForm((current) => ({ ...current, 'Bearing List': list, 'Required Bearing': '', 'Required Quantity': '' }))}
          />}
          {error && <div className="inline-message inline-error">{error}</div>}
          <div className="modal-footer"><span>Fields marked <i>*</i> are required</span><button type="button" className="button button-muted" onClick={() => { setForm({}); setEditing(null) }}>Cancel</button><button className="button button-primary" type="submit">{editing ? 'Save changes' : sheetName === 'Work_Orders' ? 'Create work order' : 'Add record'}</button></div>
        </form>
      </div>) : null}
      {completingWorkOrder && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          setCompletingWorkOrder(null)
          setError('')
        }
      }}>
        <form className="record-modal work-order-completion-modal" onSubmit={finishWorkOrder}>
          <div className="modal-header"><div><span className="eyebrow">FINISH THE WORK</span><h2>Complete work order</h2><p>{String(completingWorkOrder['Work Order ID'])} · {String(completionEquipment?.['Equipment Tag'] || completingWorkOrder['Equipment ID'])} · {String(completingWorkOrder['Equipment ID'])}</p></div><button type="button" className="icon-button light" onClick={() => { setCompletingWorkOrder(null); setError('') }} aria-label="Close"><X size={18} /></button></div>
          <p className="completion-explainer">Confirm the date and the bearings that were really used. They left stock when the order was saved; if you change the list here, the stock follows.</p>
          <BearingListEditor
            data={data}
            onAddBearing={setSheetsRows}
            overhaul={isOverhaul(completingWorkOrder)}
            taken={takenFor(completingWorkOrder)}
            equipmentId={String(completingWorkOrder['Equipment ID'] ?? '')}
            value={String(completingWorkOrder['Bearing List'] ?? '')}
            onChange={(list) => setCompletingWorkOrder({ ...completingWorkOrder, 'Bearing List': list, 'Required Bearing': '', 'Required Quantity': '' })}
          />
          {completionDemand?.error && <div className="inline-message inline-error" role="alert">{completionDemand.error}</div>}
          <div className="form-grid">
            <label className="form-field"><span>Actual completion date<i>*</i></span><input type="date" required value={completionDate} onChange={(event) => setCompletionDate(event.target.value)} /></label>
            <label className="form-field"><span>Maintenance category<i>*</i></span><select required value={completionCategory} onChange={(event) => setCompletionCategory(event.target.value)}><option value="">Select category</option>{completionCategoryOptions.map((option) => <option key={option}>{option}</option>)}</select></label>
            <label className="form-field wide-field"><span>Select spare motor to issue (optional)</span><select value={completionSpareMotorId} onChange={(event) => setCompletionSpareMotorId(event.target.value)}><option value="">No spare motor issued</option>{completionSpareMotors.map((motor) => <option key={String(motor['Spare Motor ID'])} value={String(motor['Spare Motor ID'])}>{String(motor['Motor Tag'] || motor['Spare Motor ID'])} · {motor.Quantity} available</option>)}</select>{completionSpareMotors.length === 0 && <small className="field-hint">No available spare motor with approved compatibility for this equipment.</small>}</label>
            {selectedCompletionSpareMotor && <label className="form-field"><span>Spare motor quantity<i>*</i></span><input type="number" min={1} max={Number(selectedCompletionSpareMotor.Quantity)} step={1} required value={completionSpareMotorQuantity} onChange={(event) => setCompletionSpareMotorQuantity(Number(event.target.value))} /></label>}
            <label className="form-field wide-field"><span>Completion remarks</span><textarea rows={2} value={completionRemarks} onChange={(event) => setCompletionRemarks(event.target.value)} /></label>
          </div>
          {error && <div className="inline-message inline-error" role="alert">{error}</div>}
          <div className="modal-footer"><span>Adds the work to the maintenance history.</span><button type="button" className="button button-muted" onClick={() => { setCompletingWorkOrder(null); setError('') }}>Cancel</button><button className="button button-primary" type="submit" disabled={Boolean(completionDemand?.error)}><Check size={14} /> Complete work order</button></div>
        </form>
      </div>}
    </>
  )
}
