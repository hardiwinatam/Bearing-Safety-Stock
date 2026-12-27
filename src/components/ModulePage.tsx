import { useMemo, useState, type FormEvent } from 'react'
import { ArrowDownToLine, ArrowLeftRight, Check, Download, FileSpreadsheet, Plus, Search, Trash2, Undo2, X } from 'lucide-react'
import { useWorkspace } from '../context/useWorkspace'
import { columnsBySheet, idColumnBySheet } from '../data/sheets'
import { isOverhaul, parseBearingList } from '../lib/bearingList'
import { isInductionMotor, overhaulClassFromMotorGrade } from '../lib/equipment'
import { findScheduleForOrder } from '../lib/safetyStock'
import { validateRows, validateWorkOrderRename } from '../lib/validation'
import { localDateValue, sameRow } from '../lib/values'
import { reconcileStockTransaction } from '../lib/inventory'
import { availableCompatibleSpareMotors, completeWorkOrder, getWorkOrderBearingDemand, undoWorkOrderCompletion } from '../lib/workOrders'
import { cleanInitials, nextWorkOrderId, readInitials, rememberInitials } from '../lib/workOrderId'
import { BearingListEditor } from './BearingListEditor'
import { SafetyStockPanel } from './SafetyStockPanel'
import type { DataRow, SheetDefinition } from '../types'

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

const idPrefixes: Record<string, string> = {
  Equipment_Master: 'EQ', Bearing_Master: 'BRG', Bearing_Mapping: 'MAP', Identification_Log: 'ID', Inventory: 'INV',
  Stock_Transactions: 'TXN', Maintenance_History: 'HIS', Overhaul_Schedule: 'OVH', Work_Orders: 'WO',
  Spare_Motor: 'SPM', Spare_Compatibility: 'CMP', Safety_Stock_Analysis: 'SSA',
}

/** Date plus random letters, so two technicians adding records at the same time do not get the same ID. */
function newRecordId(sheetName: string, existing: Set<string>): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  for (;;) {
    const suffix = Array.from(crypto.getRandomValues(new Uint8Array(4)), (value) => letters[value % letters.length]).join('')
    const id = `${idPrefixes[sheetName] ?? 'NEW'}-${localDateValue().slice(2).replaceAll('-', '')}-${suffix}`
    if (!existing.has(id)) return id
  }
}

function bearingListText(order: DataRow, codes: Map<string, string>): string {
  const { items, error } = parseBearingList(order['Bearing List'])
  if (error) return String(order['Bearing List'])
  if (!items) return 'Motor list'
  return items.map((item) => `${item.quantity} × ${codes.get(item.bearingId) || item.bearingId}`).join('; ') || 'No bearings'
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
  const { data, setSheetRows, setSheetsRows, markExported, dirty, persistenceError } = useWorkspace()
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<DataRow | null>(null)
  const [form, setForm] = useState<DataRow>({})
  const [initials, setInitials] = useState(readInitials)
  const [completingWorkOrder, setCompletingWorkOrder] = useState<DataRow | null>(null)
  const [completionDate, setCompletionDate] = useState('')
  const [completionCategory, setCompletionCategory] = useState('')
  const [completionRemarks, setCompletionRemarks] = useState('')
  const [completionSpareMotorId, setCompletionSpareMotorId] = useState('')
  const [completionSpareMotorQuantity, setCompletionSpareMotorQuantity] = useState(1)
  const [showSourceRegister, setShowSourceRegister] = useState(false)
  const [targetEquipment, setTargetEquipment] = useState('All equipment')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const sheetName = reports ? 'Equipment_Master' : definition.name
  const rows = data[sheetName] ?? emptyRows
  const columns = columnsBySheet[sheetName as keyof typeof columnsBySheet] ?? []
  const idColumn = idColumnBySheet[sheetName as keyof typeof idColumnBySheet]
  // Only the app reads this column, when a completion is undone.
  const shownColumns = columns.filter((column) => column !== 'Before Completion')
  const visibleRows = useMemo(() => rows.filter((row) => Object.values(row).some((cell) => String(cell ?? '').toLowerCase().includes(query.toLowerCase()))), [rows, query])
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
  const formColumns = sheetName === 'Work_Orders' && !editing
    ? columns.filter((column) => ['Work Order ID', 'Equipment ID', 'Maintenance Category', 'Maintenance Type', 'Planned Date', 'Remarks'].includes(column))
    : columns.filter((column) => !['Received From Order', 'Bearing List', 'Before Completion'].includes(column)
      // The bearing list replaced these two. They are shown only for older orders that use them.
      && (!['Required Bearing', 'Required Quantity'].includes(column) || sheetName !== 'Work_Orders' || Boolean(form[column])))
  const showBearingList = sheetName === 'Work_Orders' && isOverhaul(form)
    && !['completed', 'cancelled'].includes(String(form['Maintenance Status'] ?? '').toLowerCase())
    && isInductionMotor((data.Equipment_Master ?? []).find((row) => row['Equipment ID'] === form['Equipment ID'])?.['Equipment Type'])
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
    if (column === 'Equipment ID' && sheetName !== 'Equipment_Master') {
      return (data.Equipment_Master ?? [])
        .filter((item) => sheetName !== 'Work_Orders' || editing || isInductionMotor(item['Equipment Type']))
        .map((item) => String(item['Equipment ID'] ?? '')).filter(Boolean)
    }
    if (column === 'Bearing ID' && sheetName !== 'Bearing_Master') {
      return (data.Bearing_Master ?? []).map((item) => String(item['Bearing ID'] ?? '')).filter(Boolean)
    }
    if (column === 'Spare Motor ID' && sheetName !== 'Spare_Motor') {
      return (data.Spare_Motor ?? []).map((item) => String(item['Spare Motor ID'] ?? '')).filter(Boolean)
    }
    if (column === 'Maintenance Type' && sheetName === 'Work_Orders') {
      return [...new Set([...(optionsFor(column) ?? []), String(form[column] ?? '')].filter(Boolean))]
    }
    if (column === 'Maintenance Status' && sheetName === 'Work_Orders') {
      return ['Planned', 'In Progress', 'Cancelled', ...(String(form[column] ?? '').toLowerCase() === 'completed' ? ['Completed'] : [])]
    }
    return optionsFor(column)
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

  function openCreate() {
    setEditing(null)
    const newForm = makeRecord(columns, idColumn, newRecordId(sheetName, new Set(rows.map((row) => String(row[idColumn] ?? '')))))
    if (sheetName === 'Work_Orders') {
      newForm['Work Order ID'] = nextWorkOrderId(data, initials)
      newForm['Maintenance Type'] = 'Overhaul'
      newForm['Maintenance Status'] = 'Planned'
      newForm['Maintenance Category'] = ''
      newForm['Planned Date'] = ''
      newForm['Required Bearing'] = ''
      newForm['Required Quantity'] = ''
    }
    setForm(newForm)
    setError('')
    setSuccess('')
  }

  function openEdit(row: DataRow) {
    setEditing(row)
    setForm({
      ...row,
      ...(sheetName === 'Stock_Transactions' && !row['Item Type']
        ? { 'Item Type': row['Spare Motor ID'] ? 'Spare Motor' : 'Bearing' }
        : {}),
    })
    setError('')
    setSuccess('')
  }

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
    const changeLabel = `${definition.label}: ${String(form[idColumn] ?? '')} ${editing ? 'edited' : 'added'}`
    let nextRows = editing
      ? rows.map((row) => row[idColumn] === editing[idColumn] ? record : row)
      : [...rows, record]
    const issue = validateRows(sheetName, nextRows, { ...data, [sheetName]: nextRows })
    if (issue) {
      setError(issue)
      return
    }
    if (sheetName === 'Work_Orders' && editing) {
      const renameIssue = validateWorkOrderRename(String(editing[idColumn] ?? '').trim(), String(form[idColumn] ?? '').trim(), data)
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
    if (sheetName === 'Stock_Transactions') {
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
    setEditing(null)
    setForm({})
    setSuccess(editing ? 'Record updated.' : 'Record added.')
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
    const dependent = (relatedSheets[sheetName] ?? []).find(([sheet, field]) => (data[sheet] ?? []).some((item) =>
      String(item[field] ?? '') === String(row[field] ?? id)))
    if (dependent) {
      setError(`Cannot delete ${id}: it is referenced in ${dependent[0].replaceAll('_', ' ')}.`)
      return
    }
    if (!window.confirm(`Delete record ${id}? You can bring it back with Undo.`)) return
    const changeLabel = `${definition.label}: ${id} deleted`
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
    } else {
      setSheetRows(sheetName, rows.filter((item) => item[idColumn] !== row[idColumn]), changeLabel)
    }
    setSuccess(`Record ${id} deleted.`)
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
    setSheetsRows(result.updates, `Work orders: ${String(completingWorkOrder['Work Order ID'])} completed`)
    setCompletingWorkOrder(null)
    setError('')
    setSuccess('Work order completed. Maintenance history and stock transactions were recorded together.')
  }

  function undoCompletion(workOrder: DataRow) {
    const id = String(workOrder['Work Order ID'])
    const result = undoWorkOrderCompletion(data, workOrder)
    if (result.error || !result.updates) {
      setError(result.error || 'Unable to undo this work order.')
      return
    }
    if (!window.confirm(`Undo the completion of ${id}?\n\nIts bearings (${bearingListText(workOrder, bearingCodes)}) and any spare motor go back to stock, and its maintenance history is removed. The work order stays, so you can complete it again.`)) return
    setSheetsRows(result.updates, `Work orders: completion of ${id} undone`)
    setError('')
    setSuccess(`Completion of ${id} undone. Its bearings are back in stock.`)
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
              ? <button className="button button-muted" onClick={() => setShowSourceRegister((visible) => !visible)}>{showSourceRegister ? 'Hide' : 'Show'} source values & advanced inputs ({rows.length})</button>
              : <button className="button button-primary" onClick={openCreate}><Plus size={16} /> {sheetName === 'Work_Orders' ? 'Add work order' : 'Add record'}</button>}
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
          <div><h2>{reports ? 'Equipment report preview' : `${definition.label} register`}</h2><p>{visibleRows.length} of {rows.length} records {dirty && <span className="dirty-inline">· Not exported yet</span>}</p></div>
          <div className="table-tools"><label className="search-field"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search records..." /></label>{(embedded || sheetName === 'Safety_Stock_Analysis') && !reports && <button className="button button-primary button-small" onClick={openCreate}><Plus size={15} /> Add record</button>}{!reports && <button className="button button-muted button-small" onClick={exportCsv}><ArrowDownToLine size={15} /> CSV</button>}{!reports && <button className="button button-muted button-small" onClick={exportXlsx}><FileSpreadsheet size={15} /> Excel</button>}</div>
        </div>
        <div className="table-scroll"><table className="data-table register-table"><thead><tr>{shownColumns.map((column) => <th key={column}>{column}</th>)}{!reports && <th className="actions-heading">ACTIONS</th>}</tr></thead>
          <tbody>{visibleRows.map((row, index) => <tr key={String(row[idColumn] ?? index)}>{shownColumns.map((column) => {
            const value = sheetName === 'Work_Orders' && column === 'Bearing List'
              ? bearingListText(row, bearingCodes)
              : display(row[column])
            return <td key={column}>{column.includes('Status') ? <span className={`status-pill ${String(row[column] ?? '').toLowerCase().includes('verif') || String(row[column] ?? '').toLowerCase() === 'available' || String(row[column] ?? '').toLowerCase() === 'in service' ? 'status-healthy' : String(row[column] ?? '').toLowerCase().includes('unident') || String(row[column] ?? '').toLowerCase().includes('pending') ? 'status-warning' : 'status-neutral'}`}>{value}</span> : <span title={value}>{value}</span>}</td>
          })}{!reports && <td className="row-actions">{sheetName === 'Work_Orders' && String(row['Maintenance Type'] ?? '').toLowerCase().includes('overhaul') && !['completed', 'cancelled'].includes(String(row['Maintenance Status'] ?? '').toLowerCase()) && <button className="complete-action" onClick={() => openCompleteWorkOrder(row)}><Check size={12} /> Complete & issue</button>}{sheetName === 'Work_Orders' && isOverhaul(row) && String(row['Maintenance Status'] ?? '').toLowerCase() === 'completed' && <button className="complete-action" onClick={() => undoCompletion(row)}><Undo2 size={12} /> Undo completion</button>}<button onClick={() => openEdit(row)}>Edit</button><button className="delete-action" onClick={() => remove(row)} aria-label={`Delete ${String(row[idColumn] ?? 'record')}`} title="Delete"><Trash2 size={14} /></button></td>}</tr>)}
          {visibleRows.length === 0 && <tr><td className="empty-table" colSpan={columns.length + (reports ? 0 : 1)}>{query ? 'No matching records found.' : 'No records yet. Add a record or import your workbook.'}</td></tr>}</tbody>
        </table></div>
        <div className="table-footer"><span>Showing <strong>{visibleRows.length}</strong> records</span><span>Changes are saved on this device</span></div>
      </section>}
      {!reports && <div className="module-rule"><ArrowLeftRight size={16} /><span>{sheetName === 'Work_Orders' ? 'Create an overhaul order with its motor and planned date. When finished, choose Complete & issue to create linked history and bearing/spare-motor stock transactions in one save. Exactly the bearings in the order\'s list are taken out of stock; you can remove or add bearings until then. Any spare motor issued must be approved as compatible. Undo completion puts everything back in stock.' : sheetName === 'Overhaul_Schedule' ? 'Daily overhauls follow their year/date schedule. SDM demand stays conditional until a plant shutdown is planned; enter a year (YYYY) or exact date in Planned Shutdown.' : sheetName === 'Bearing_Mapping' ? 'Identified bearing links contribute to forecasts even while verification is pending; verify them before procurement.' : sheetName === 'Stock_Transactions' ? 'Transactions can move Bearing or Spare Motor stock in/out. Stock In is taken off the open order quantity first; use a Stock Adjustment for returned stock. Stock availability is checked before saving; signed adjustments require an Authorized By entry.' : sheetName === 'Spare_Compatibility' ? 'Spare recommendations require an approved compatibility assessment across electrical and mechanical factors.' : 'Changes stay on this device until you export the workbook.'}</span></div>}
      {editing !== null || (form && Object.keys(form).length > 0) ? (Object.keys(form).length > 0 && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) { setForm({}); setEditing(null) } }}>
        <form className="record-modal" onSubmit={save}>
          <div className="modal-header"><div><span className="eyebrow">{editing ? 'UPDATE RECORD' : sheetName === 'Work_Orders' ? 'NEW WORK ORDER' : 'NEW ENTRY'}</span><h2>{editing ? `Edit ${definition.label.toLowerCase()}` : sheetName === 'Work_Orders' ? 'Create overhaul work order' : `Add ${definition.label.toLowerCase()}`}</h2></div><button type="button" className="icon-button light" onClick={() => { setForm({}); setEditing(null) }} aria-label="Close"><X size={18} /></button></div>
          <div className="form-grid">{sheetName === 'Work_Orders' && !editing && <label className="form-field">
            <span>Your initials{!form['Work Order ID'] && <i>*</i>}</span>
            <input required={!form['Work Order ID']} value={initials} onChange={(event) => changeInitials(event.target.value)} placeholder="For example KN" autoComplete="off" />
            <small className="field-hint">Used in the work order number and remembered on this device.</small>
          </label>}{formColumns.map((column) => {
            const options = linkedOptions(column)
            const required = column === idColumn
              || (sheetName === 'Work_Orders' && ['Equipment ID', 'Maintenance Category', 'Maintenance Type', 'Planned Date'].includes(column))
            const fieldLabel = sheetName === 'Work_Orders' && !editing && column === 'Equipment ID' ? 'Equipment / Motor' : column
            return <label className={`form-field ${column === 'Remarks' ? 'wide-field' : ''}`} key={column}><span>{fieldLabel}{required && <i>*</i>}</span>
              {column.toLowerCase().includes('remarks')
                ? <textarea value={String(form[column] ?? '')} onChange={(event) => setForm((current) => ({ ...current, [column]: event.target.value }))} rows={2} />
                : column === 'Equipment ID' && sheetName === 'Work_Orders' && !editing
                  ? <select required={required} value={String(form[column] ?? '')} onChange={(event) => {
                    const equipment = data.Equipment_Master?.find((row) => String(row['Equipment ID'] ?? '') === event.target.value)
                    setForm((current) => ({
                      ...current,
                      [column]: event.target.value,
                      'Bearing List': '',
                      'Maintenance Category': defaultMaintenanceCategory(equipment),
                    }))
                  }}><option value="">Select induction motor</option>{(data.Equipment_Master ?? []).filter((equipment) => isInductionMotor(equipment['Equipment Type'])).map((equipment) => <option key={String(equipment['Equipment ID'])} value={String(equipment['Equipment ID'])}>{String(equipment['Equipment Tag'] || equipment['Equipment Name'] || 'Motor')} · {String(equipment['Equipment ID'])}{equipment['Equipment Name'] ? ` · ${String(equipment['Equipment Name'])}` : ''}</option>)}</select>
                : options
                  ? <select required={required} value={String(form[column] ?? '')} onChange={(event) => setForm((current) => ({
                    ...current,
                    [column]: event.target.value,
                    ...(sheetName === 'Work_Orders' && column === 'Equipment ID' ? { 'Bearing List': '' } : {}),
                    ...(sheetName === 'Stock_Transactions' && column === 'Item Type'
                      ? event.target.value === 'Bearing' ? { 'Spare Motor ID': '' } : { 'Bearing ID': '' }
                      : {}),
                  }))}>{(!String(form[column] ?? '').trim() || ['Bearing ID', 'Spare Motor ID'].includes(column) && sheetName !== 'Bearing_Master' && sheetName !== 'Spare_Motor' ? ['', ...options] : options).map((option) => <option key={option} value={option}>{option || '— Select —'}</option>)}</select>
                  : <input required={required} type={inputType(column)} value={String(form[column] ?? '')} onChange={(event) => setForm((current) => ({ ...current, [column]: event.target.type === 'number' ? (event.target.value === '' ? '' : Number(event.target.value)) : event.target.value }))} placeholder={`Enter ${column.toLowerCase()}`} />}
            </label>
          })}</div>
          {showBearingList && <BearingListEditor
            key={String(form['Equipment ID'])}
            data={data}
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
          <div className="modal-header"><div><span className="eyebrow">OVERHAUL COMPLETE</span><h2>Complete work order</h2><p>{String(completingWorkOrder['Work Order ID'])} · {String(completionEquipment?.['Equipment Tag'] || completingWorkOrder['Equipment ID'])} · {String(completingWorkOrder['Equipment ID'])}</p></div><button type="button" className="icon-button light" onClick={() => { setCompletingWorkOrder(null); setError('') }} aria-label="Close"><X size={18} /></button></div>
          <p className="completion-explainer">Confirm the actual date and bearing issue. The system will link the work order, maintenance history, and stock transactions in one save.</p>
          <BearingListEditor
            data={data}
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
          <div className="modal-footer"><span>Creates maintenance history and stock-out transactions for each bearing.</span><button type="button" className="button button-muted" onClick={() => { setCompletingWorkOrder(null); setError('') }}>Cancel</button><button className="button button-primary" type="submit" disabled={Boolean(completionDemand?.error)}><Check size={14} /> Complete & issue stock</button></div>
        </form>
      </div>}
    </>
  )
}
