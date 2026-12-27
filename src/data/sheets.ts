import type { SheetDefinition, SheetName, WorkbookData } from '../types'
import { sheetNames } from '../types'

export const columnsBySheet: Record<SheetName, string[]> = {
  Equipment_Master: ['Equipment ID', 'Equipment Tag', 'Equipment Name', 'Equipment Type', 'Location / Plant Area', 'Process Unit', 'Manufacturer', 'Model', 'Power Rating (kW)', 'Voltage', 'Current', 'Frequency', 'RPM', 'Serial Number', 'Frame Size', 'Mounting', 'Criticality', 'Motor Grade', 'Operating Status', 'Remarks'],
  Bearing_Master: ['Bearing ID', 'Bearing Code', 'Manufacturer', 'Bearing Type', 'Bore (mm)', 'Outer Diameter (mm)', 'Width (mm)', 'Clearance', 'Equivalent Bearing Code', 'Supplier', 'Lead Time', 'MOQ', 'Packaging Quantity', 'Remarks'],
  Bearing_Mapping: ['Mapping ID', 'Equipment ID', 'Bearing ID', 'Bearing Position', 'Quantity per Position', 'Identification Status', 'Verification Status', 'Source of Information', 'Verified By', 'Verification Date', 'Remarks'],
  Identification_Log: ['Identification ID', 'Equipment ID', 'Bearing Position', 'Proposed Bearing Code', 'Identification Status', 'Verification Status', 'Source of Information', 'Identified By', 'Identification Date', 'Verified By', 'Verification Date', 'Remarks'],
  Inventory: ['Inventory ID', 'Bearing ID', 'Quantity On Hand', 'Quantity Reserved', 'Quantity On Order', 'Storage Location', 'Minimum Stock', 'Safety Stock', 'Reorder Point', 'Maximum Stock', 'Last Updated'],
  Stock_Transactions: ['Transaction ID', 'Item Type', 'Bearing ID', 'Spare Motor ID', 'Transaction Type', 'Quantity', 'Work Order ID', 'Transaction Date', 'Storage Location', 'Authorized By', 'Remarks', 'Received From Order', 'Recorded At', 'Recorded By'],
  Maintenance_History: ['History ID', 'Equipment ID', 'Maintenance Category', 'Maintenance Type', 'Maintenance Date', 'Bearing Code', 'Quantity Replaced', 'Work Order ID', 'Remarks', 'Maintenance Year', 'Source Equipment Tag', 'History Source', 'Recorded At', 'Recorded By'],
  Overhaul_Schedule: ['Schedule ID', 'Equipment ID', 'Last Overhaul Date', 'Overhaul Interval', 'Next Overhaul Date', 'Planned Shutdown', 'Schedule Status', 'Last Overhaul Year', 'Next Overhaul Year', 'Source Cycle', 'Overhaul Class', 'Source Overhaul Class', 'Maintenance Strategy', 'Source Equipment Tag', 'Source Area', 'Source Equipment Type', 'Source Remarks', 'Tracked History Years'],
  Work_Orders: ['Work Order ID', 'Equipment ID', 'Maintenance Category', 'Maintenance Type', 'Planned Date', 'Actual Date', 'Maintenance Status', 'Required Bearing', 'Required Quantity', 'Remarks', 'Schedule ID', 'Bearing List', 'Before Completion', 'Recorded By'],
  Spare_Motor: ['Spare Motor ID', 'Motor Tag', 'Manufacturer', 'Model', 'Power', 'Voltage', 'Current', 'RPM', 'Frame Size', 'Mounting', 'Shaft Dimensions', 'Fan Side Bearing', 'Load Side Bearing', 'Storage Location', 'Physical Condition', 'Last Inspection', 'Availability Status', 'Quantity', 'Area', 'Source Status', 'Remarks'],
  Spare_Compatibility: ['Compatibility ID', 'Spare Motor ID', 'Equipment ID', 'Voltage Compatible', 'Frequency Compatible', 'RPM Compatible', 'Frame Compatible', 'Mounting Compatible', 'Shaft Compatible', 'Electrical Compatible', 'Operational Suitability', 'Approval Status', 'Approved By', 'Remarks'],
  Safety_Stock_Analysis: ['Analysis ID', 'Bearing ID', 'Analysis Period', 'Service Level', 'Demand Method', 'Average Demand', 'Demand Standard Deviation', 'Lead Time', 'Lead Time Standard Deviation', 'Forecast Demand During Lead Time', 'Safety Stock', 'Reorder Point', 'Maximum Stock', 'Calculation Notes'],
}

export const optionalColumnsBySheet: Partial<Record<SheetName, string[]>> = {
  Equipment_Master: ['Motor Grade'],
  Maintenance_History: ['Maintenance Year', 'Source Equipment Tag', 'History Source', 'Recorded At', 'Recorded By'],
  Overhaul_Schedule: ['Last Overhaul Year', 'Next Overhaul Year', 'Source Cycle', 'Overhaul Class', 'Source Overhaul Class', 'Maintenance Strategy', 'Source Equipment Tag', 'Source Area', 'Source Equipment Type', 'Source Remarks', 'Tracked History Years'],
  Stock_Transactions: ['Item Type', 'Spare Motor ID', 'Received From Order', 'Recorded At', 'Recorded By'],
  Work_Orders: ['Schedule ID', 'Bearing List', 'Before Completion', 'Recorded By'],
  Spare_Motor: ['Quantity', 'Area', 'Source Status', 'Remarks'],
}

/** The pages with their menu group. The side menu shows them in this order. */
export const sheetDefinitions: SheetDefinition[] = [
  { name: 'Equipment_Master', path: 'equipment', label: 'Equipment Database', description: 'Equipment identity, technical specifications, and operating context', icon: 'factory', columns: columnsBySheet.Equipment_Master, section: 'master' },
  { name: 'Identification_Log', path: 'identification', label: 'Identification tracker', description: 'Unidentified bearing positions and verification', icon: 'scan-search', columns: columnsBySheet.Identification_Log, section: 'master' },
  { name: 'Overhaul_Schedule', path: 'overhaul', label: 'Overhaul forecast', description: 'Equipment-specific overhaul planning', icon: 'calendar-clock', columns: columnsBySheet.Overhaul_Schedule, section: 'master' },
  { name: 'Work_Orders', path: 'work-orders', label: 'Work orders', description: 'Planned and unplanned maintenance demand', icon: 'clipboard-list', columns: columnsBySheet.Work_Orders, section: 'operations' },
  { name: 'Stock_Transactions', path: 'transactions', label: 'Stock transactions', description: 'Auditable stock movement history', icon: 'arrow-left-right', columns: columnsBySheet.Stock_Transactions, section: 'operations' },
  { name: 'Maintenance_History', path: 'history', label: 'Maintenance history', description: 'Completed maintenance and bearing replacement history', icon: 'history', columns: columnsBySheet.Maintenance_History, section: 'operations' },
  { name: 'Inventory', path: 'inventory', label: 'Inventory', description: 'On-hand stock, reservations and reorder levels', icon: 'boxes', columns: columnsBySheet.Inventory, section: 'warehouse' },
  { name: 'Spare_Motor', path: 'spares', label: 'Spare motors', description: 'Electrical Section spare motor register', icon: 'box', columns: columnsBySheet.Spare_Motor, section: 'warehouse' },
  { name: 'Spare_Compatibility', path: 'compatibility', label: 'Compatibility', description: 'Approved spare motor compatibility assessments', icon: 'cable', columns: columnsBySheet.Spare_Compatibility, section: 'analysis' },
  { name: 'Safety_Stock_Analysis', path: 'safety-stock', label: 'Safety stock', description: 'Demand analysis and procurement recommendations', icon: 'chart-no-axes-combined', columns: columnsBySheet.Safety_Stock_Analysis, section: 'analysis' },
]

export const bearingMasterDefinition: SheetDefinition = {
  name: 'Bearing_Master',
  path: 'bearing-specification',
  label: 'Bearing master catalog',
  description: 'Unique bearing specifications reused across equipment',
  icon: 'circle-dot',
  columns: columnsBySheet.Bearing_Master,
  section: 'master',
}

export const bearingMappingDefinition: SheetDefinition = {
  name: 'Bearing_Mapping',
  path: 'bearing-specification',
  label: 'Equipment bearing assignments',
  description: 'Bearing positions and verified specifications linked to equipment',
  icon: 'git-branch',
  columns: columnsBySheet.Bearing_Mapping,
  section: 'master',
}

export const emptyWorkbook = (): WorkbookData =>
  Object.fromEntries(sheetNames.map((name) => [name, []]))

export const idColumnBySheet: Record<SheetName, string> = Object.fromEntries(
  sheetNames.map((name) => [name, columnsBySheet[name][0]]),
) as Record<SheetName, string>
