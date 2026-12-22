import type { DataRow, WorkbookData } from '../types'
import { isInductionMotor } from './equipment'

export const serviceFactors: Record<string, number> = {
  '90%': 1.282,
  '95%': 1.645,
  '97.5%': 1.96,
  '99%': 2.326,
}

export interface SafetyStockResult {
  bearingId: string
  bearingCode: string
  method: string
  historyEvents: number
  demandMonths: number
  historyYearsTracked: number
  sourceSafetyStock: number | null
  shutdownDemand: number
  dailyPlannedDemand: number
  dailyUnplannedDemand: number
  totalHistoricalDemand: number
  averageMonthlyDemand: number | null
  averageAnnualDemand: number | null
  annualDemandStandardDeviation: number | null
  demandStandardDeviation: number | null
  leadTimeDays: number | null
  forecastDemandDuringLeadTime: number | null
  safetyStock: number | null
  recommendedSafetyStock: number | null
  reorderPoint: number | null
  stockingTarget: number | null
  maximumStock: number | null
  inventoryPosition: number
  plannedDemand: number
  scheduledDailyDemand: number
  scheduledShutdownDemand: number
  conditionalShutdownDemand: number
  unclassifiedScheduledDemand: number
  netProcurement: number | null
  note: string
}

export interface BearingPurchaseAlert extends SafetyStockResult {
  alertStatus: 'stockout' | 'reorder'
}

interface HistoryAggregate {
  monthly: Map<string, number>
  annual: Map<string, number>
  events: number
  annualEvents: number
  shutdown: number
  planned: number
  unplanned: number
  total: number
}

interface DueInfo {
  year: number
  inHorizon: boolean
  exactDate: string | null
}

const daysPerMonth = 365.2425 / 12
const dayMs = 86400000
const numeric = (value: unknown): number => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

function addMonths(date: Date, count: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + count, 1)
}

function exactDate(value: unknown): string | null {
  const source = String(value ?? '').trim()
  const iso = source.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`
  if (!source || /^\d{4}$/.test(source)) return null
  const parsed = new Date(source)
  if (!Number.isFinite(parsed.getTime())) return null
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`
}

function dueInfo(schedule: DataRow, now: Date, horizonEnd: Date): DueInfo | null {
  const date = exactDate(schedule['Next Overhaul Date'])
  const firstDay = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (date) {
    const due = new Date(`${date}T00:00:00`)
    return {
      year: due.getFullYear(),
      inHorizon: due >= firstDay && due <= horizonEnd,
      exactDate: date,
    }
  }
  const yearValue = String(schedule['Next Overhaul Year'] ?? '').trim()
    || (/^\d{4}$/.test(String(schedule['Next Overhaul Date'] ?? '').trim())
      ? String(schedule['Next Overhaul Date']).trim()
      : '')
  if (!/^(19|20|21)\d{2}$/.test(yearValue)) return null
  const year = Number(yearValue)
  return {
    year,
    inHorizon: year >= now.getFullYear() && year <= horizonEnd.getFullYear(),
    exactDate: null,
  }
}

function shutdownInfo(value: unknown, now: Date, horizonEnd: Date): { year: number; inHorizon: boolean } | null {
  const date = exactDate(value)
  if (date) {
    const parsed = new Date(`${date}T00:00:00`)
    const firstDay = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    return {
      year: parsed.getFullYear(),
      inHorizon: parsed >= firstDay && parsed <= horizonEnd,
    }
  }
  const year = String(value ?? '').trim()
  if (!/^(19|20|21)\d{2}$/.test(year)) return null
  const numericYear = Number(year)
  return {
    year: numericYear,
    inHorizon: numericYear >= now.getFullYear() && numericYear <= horizonEnd.getFullYear(),
  }
}

function scheduleClass(value: unknown): 'daily' | 'sdm' | 'mixed' | 'unknown' {
  const normalized = String(value ?? '').toLowerCase().replace(/\s/g, '')
  if (normalized === 'daily') return 'daily'
  if (normalized === 'sdm') return 'sdm'
  if (normalized === 'sdm/daily' || normalized === 'daily/sdm') return 'mixed'
  return 'unknown'
}

function isOverhaul(row: DataRow): boolean {
  return String(row['Maintenance Type'] ?? '').toLowerCase().includes('overhaul')
}

function isShutdownCategory(value: unknown): boolean {
  const category = String(value ?? '').toLowerCase()
  return category.includes('shutdown') || category.includes('sdm')
}

export function hasSameScheduleOrder(order: DataRow, schedule: DataRow, equipmentId: string): boolean {
  if (String(order['Equipment ID'] ?? '') !== equipmentId
    || !String(order['Maintenance Type'] ?? '').toLowerCase().includes('overhaul')) return false
  const planned = exactDate(order['Planned Date'])
  if (!planned) return false
  const scheduledDate = exactDate(schedule['Next Overhaul Date'])
  if (scheduledDate) return planned.slice(0, 7) === scheduledDate.slice(0, 7)
  const rawYear = String(schedule['Next Overhaul Year'] ?? '').trim()
    || String(schedule['Next Overhaul Date'] ?? '').trim()
  return /^\d{4}$/.test(rawYear) && planned.slice(0, 4) === rawYear
}

export function calculateSafetyStock(
  data: WorkbookData,
  serviceLevel: keyof typeof serviceFactors,
  now = new Date(),
): SafetyStockResult[] {
  const historyByCode = new Map<string, HistoryAggregate>()
  const trackedYears = new Set<string>()
  const firstMonth = addMonths(new Date(now.getFullYear(), now.getMonth(), 1), -11)
  const monthKeys = Array.from({ length: 12 }, (_, index) => monthKey(addMonths(firstMonth, index)))
  const equipmentById = new Map((data.Equipment_Master ?? []).map((row) => [String(row['Equipment ID'] ?? ''), row]))
  const hasTrackerCoverageMetadata = (data.Overhaul_Schedule ?? [])
    .some((schedule) => Boolean(String(schedule['Tracked History Years'] ?? '').trim()))
  const bearingsById = new Map((data.Bearing_Master ?? []).map((row) => [
    String(row['Bearing ID'] ?? ''),
    String(row['Bearing Code'] ?? ''),
  ]))
  const mappingsByEquipment = new Map<string, Map<string, number>>()
  for (const schedule of data.Overhaul_Schedule ?? []) {
    for (const year of String(schedule['Tracked History Years'] ?? '').split(/[,\s;]+/)) {
      if (/^(19|20|21)\d{2}$/.test(year) && Number(year) <= now.getFullYear()) trackedYears.add(year)
    }
  }

  for (const mapping of data.Bearing_Mapping ?? []) {
    const equipmentId = String(mapping['Equipment ID'] ?? '')
    const bearingId = String(mapping['Bearing ID'] ?? '')
    const bearingCode = bearingsById.get(bearingId) ?? ''
    const identification = String(mapping['Identification Status'] ?? '').toLowerCase()
    const verification = String(mapping['Verification Status'] ?? '').toLowerCase()
    const quantity = Math.max(0, numeric(mapping['Quantity per Position']))
    if (!equipmentId || !bearingId || !bearingCode || bearingId.startsWith('OBS-BRG-')
      || identification === 'unidentified' || verification === 'rejected' || quantity === 0) continue
    const byCode = mappingsByEquipment.get(equipmentId) ?? new Map<string, number>()
    byCode.set(bearingCode, (byCode.get(bearingCode) ?? 0) + quantity)
    mappingsByEquipment.set(equipmentId, byCode)
  }

  for (const row of data.Maintenance_History ?? []) {
    const code = String(row['Bearing Code'] ?? '').trim()
    const date = exactDate(row['Maintenance Date'])
    const year = String(row['Maintenance Year'] ?? '').trim() || date?.slice(0, 4) || ''
    const historySource = String(row['History Source'] ?? '').toLowerCase()
    const trackerEvent = historySource === 'yearly tracker'
      || (!historySource && !date && isOverhaul(row))
    const equipmentId = String(row['Equipment ID'] ?? '')
    if (isOverhaul(row) && equipmentId
      && !isInductionMotor(equipmentById.get(equipmentId)?.['Equipment Type'])) continue
    if (trackerEvent && /^(19|20|21)\d{2}$/.test(year) && Number(year) <= now.getFullYear()) {
      if (!hasTrackerCoverageMetadata) trackedYears.add(year)
    }
    const mapped = mappingsByEquipment.get(equipmentId)
    const explicitQuantity = Math.max(0, numeric(row['Quantity Replaced']))
    const demands = new Map<string, number>()

    if (code) {
      const bearingQuantity = explicitQuantity || mapped?.get(code) || 0
      if (bearingQuantity > 0) demands.set(code, bearingQuantity)
    } else if (isOverhaul(row) && mapped) {
      for (const [bearingCode, quantity] of mapped) demands.set(bearingCode, quantity)
    }

    for (const [bearingCode, quantity] of demands) {
      const aggregate = historyByCode.get(bearingCode) ?? {
        monthly: new Map<string, number>(),
        annual: new Map<string, number>(),
        events: 0,
        annualEvents: 0,
        shutdown: 0,
        planned: 0,
        unplanned: 0,
        total: 0,
      }
      const category = String(row['Maintenance Category'] ?? '')
      aggregate.events++
      aggregate.total += quantity
      if (isShutdownCategory(category)) aggregate.shutdown += quantity
      else if (category.toLowerCase().includes('unplanned')) aggregate.unplanned += quantity
      else if (category.toLowerCase().includes('daily') || category.toLowerCase().includes('planned')) aggregate.planned += quantity
      if (trackerEvent && year) {
        aggregate.annual.set(year, (aggregate.annual.get(year) ?? 0) + quantity)
        aggregate.annualEvents++
      }
      if (date && date.slice(0, 7) >= monthKeys[0] && date.slice(0, 7) <= monthKeys[11]) {
        aggregate.monthly.set(date.slice(0, 7), (aggregate.monthly.get(date.slice(0, 7)) ?? 0) + quantity)
      }
      historyByCode.set(bearingCode, aggregate)
    }
  }

  const historyOrderIds = new Set((data.Maintenance_History ?? [])
    .map((row) => String(row['Work Order ID'] ?? '')).filter(Boolean))
  const openOrders = (data.Work_Orders ?? []).filter((row) => {
    const status = String(row['Maintenance Status'] ?? '').toLowerCase()
    const orderId = String(row['Work Order ID'] ?? '')
    return !['completed', 'cancelled'].includes(status) && (!orderId || !historyOrderIds.has(orderId))
  })
  const horizonEnd = new Date(now.getTime() + 365 * dayMs)
  const yearsWithHistory = [...trackedYears].sort()

  return (data.Bearing_Master ?? [])
    .filter((bearing) => !String(bearing['Bearing ID'] ?? '').startsWith('OBS-BRG-'))
    .map((bearing) => {
      const bearingId = String(bearing['Bearing ID'] ?? '')
      const bearingCode = String(bearing['Bearing Code'] ?? '')
      const history = historyByCode.get(bearingCode)
      const monthlyDemand = monthKeys.map((month) => history?.monthly.get(month) ?? 0)
      const nonZeroMonths = monthlyDemand.filter((quantity) => quantity > 0).length
      const totalRecentDemand = monthlyDemand.reduce((sum, quantity) => sum + quantity, 0)
      const average = totalRecentDemand / 12
      const variance = monthlyDemand.reduce((sum, quantity) => sum + ((quantity - average) ** 2), 0) / 11
      const standardDeviation = Math.sqrt(variance)
      const annualDemand = yearsWithHistory.map((year) => history?.annual.get(year) ?? 0)
      const averageAnnualDemand = annualDemand.length
        ? annualDemand.reduce((sum, quantity) => sum + quantity, 0) / annualDemand.length
        : null
      const annualVariance = annualDemand.length > 1
        ? annualDemand.reduce((sum, quantity) => sum + ((quantity - (averageAnnualDemand ?? 0)) ** 2), 0) / (annualDemand.length - 1)
        : null
      const annualStandardDeviation = annualVariance === null ? null : Math.sqrt(annualVariance)
      const leadTimeDays = numeric(bearing['Lead Time'])
      const leadTimeMonths = leadTimeDays / daysPerMonth
      const inventory = (data.Inventory ?? []).find((row) => String(row['Bearing ID'] ?? '') === bearingId)
      const inventoryPosition = numeric(inventory?.['Quantity On Hand'])
        + numeric(inventory?.['Quantity On Order'])
        - numeric(inventory?.['Quantity Reserved'])
      const sourceAnalysis = (data.Safety_Stock_Analysis ?? [])
        .find((row) => String(row['Bearing ID'] ?? '') === bearingId)
      const inventorySafetyStock = inventory?.['Safety Stock']
      const sourceSafetyStockValue = inventorySafetyStock === '' || inventorySafetyStock === null || inventorySafetyStock === undefined
        ? sourceAnalysis?.['Safety Stock']
        : inventorySafetyStock
      const sourceSafetyStock = sourceSafetyStockValue === '' || sourceSafetyStockValue === null || sourceSafetyStockValue === undefined
        ? null
        : Math.max(0, numeric(sourceSafetyStockValue))
      const workOrderDemand = openOrders.reduce((sum, row) => {
        const requiredBearing = String(row['Required Bearing'] ?? '').trim()
        const equipmentId = String(row['Equipment ID'] ?? '')
        const mappedQuantity = mappingsByEquipment.get(equipmentId)?.get(bearingCode) ?? 0
        if (requiredBearing) {
          return sum + (requiredBearing === bearingCode
            ? Math.max(0, numeric(row['Required Quantity']))
            : mappedQuantity)
        }
        return sum + mappedQuantity
      }, 0)
      let scheduledDailyDemand = 0
      let scheduledShutdownDemand = 0
      let conditionalShutdownDemand = 0
      let unclassifiedScheduledDemand = 0

      for (const schedule of data.Overhaul_Schedule ?? []) {
        const equipmentId = String(schedule['Equipment ID'] ?? '')
        const equipment = equipmentById.get(equipmentId)
        const status = String(schedule['Schedule Status'] ?? '').toLowerCase()
        if (!isInductionMotor(equipment?.['Equipment Type']) || ['completed', 'cancelled'].includes(status)) continue
        const due = dueInfo(schedule, now, horizonEnd)
        if (!due?.inHorizon) continue
        const hasMatchingWorkOrder = openOrders.some((order) => hasSameScheduleOrder(order, schedule, equipmentId))
        if (hasMatchingWorkOrder) continue
        const quantity = mappingsByEquipment.get(equipmentId)?.get(bearingCode) ?? 0
        if (quantity <= 0) continue
        const kind = scheduleClass(schedule['Overhaul Class'])
        if (kind === 'daily') {
          scheduledDailyDemand += quantity
        } else if (kind === 'sdm') {
          const shutdown = shutdownInfo(schedule['Planned Shutdown'], now, horizonEnd)
          if (shutdown?.inHorizon && due.year <= shutdown.year) {
            scheduledShutdownDemand += quantity
          } else if (!shutdown || !shutdown.inHorizon) {
            conditionalShutdownDemand += quantity
          }
        } else {
          unclassifiedScheduledDemand += quantity
        }
      }

      const plannedDemand = workOrderDemand + scheduledDailyDemand + scheduledShutdownDemand
      const demandEvents = history?.events ?? 0
      const insufficientMonthlyHistory = demandEvents < 6 || nonZeroMonths < 6
      const annualModelAvailable = Boolean(history?.annualEvents)
        && yearsWithHistory.length >= 2
        && annualStandardDeviation !== null
      const factor = serviceFactors[serviceLevel]
      let note = ''
      let safetyStock: number | null = null
      let reorderPoint: number | null = null
      let maximumStock: number | null = null
      let forecastDemandDuringLeadTime: number | null = null
      let method = 'No overhaul history · manual review'

      if (annualModelAvailable) {
        safetyStock = Math.ceil(factor * (annualStandardDeviation ?? 0))
        method = 'Annual overhaul variation · 1-year buffer'
        if (leadTimeDays > 0 && averageAnnualDemand !== null) {
          forecastDemandDuringLeadTime = Math.ceil(averageAnnualDemand * leadTimeDays / 365)
        }
        note = `Annual replacement demand is derived from ${yearsWithHistory.length} tracker years. Supplier lead time is ${leadTimeDays > 0 ? `${leadTimeDays} days` : 'not supplied'}; the model buffer represents one year of demand variation.`
      } else if (!insufficientMonthlyHistory && leadTimeDays > 0) {
        const leadTimeDeviationMonths = numeric(sourceAnalysis?.['Lead Time Standard Deviation']) / daysPerMonth
        const stockBuffer = leadTimeDeviationMonths > 0
          ? factor * Math.sqrt((leadTimeMonths * variance) + ((average ** 2) * (leadTimeDeviationMonths ** 2)))
          : factor * standardDeviation * Math.sqrt(leadTimeMonths)
        method = leadTimeDeviationMonths > 0 ? 'Dated demand · variable lead time' : 'Dated demand · fixed lead time'
        forecastDemandDuringLeadTime = Math.ceil(average * leadTimeMonths)
        safetyStock = Math.ceil(stockBuffer)
        maximumStock = Math.ceil((average * (leadTimeMonths + (30 / daysPerMonth))) + safetyStock)
        note = 'Uses the recent 12 monthly buckets and the supplier lead time recorded for this bearing.'
      } else if (history?.events) {
        method = 'Sparse history · manual review'
        note = annualDemand.length
          ? `Only ${demandEvents} mapped replacement events are recorded across ${yearsWithHistory.length} tracker years; review the bearing mapping and history before relying on the model buffer.`
          : `Only ${demandEvents} dated replacement records across ${nonZeroMonths} recent demand months; do not apply a statistical formula.`
      } else {
        note = 'No mapped overhaul history is available; missing history is not treated as zero future demand.'
      }

      const recommendationValues = [sourceSafetyStock, safetyStock].filter((value): value is number => value !== null)
      const recommendedSafetyStock = recommendationValues.length ? Math.max(...recommendationValues) : null
      const stockingTarget = recommendedSafetyStock !== null || plannedDemand > 0
        ? (recommendedSafetyStock ?? 0) + plannedDemand
        : null
      reorderPoint = annualModelAvailable
        ? stockingTarget
        : safetyStock !== null && forecastDemandDuringLeadTime !== null
          ? forecastDemandDuringLeadTime + safetyStock + plannedDemand
          : stockingTarget
      const netProcurement = stockingTarget === null
        ? null
        : Math.max(0, stockingTarget - inventoryPosition)
      if (conditionalShutdownDemand > 0) {
        note += `${note ? ' ' : ''}SDM demand is conditional and excluded from the stocking target until a planned shutdown year/date is entered.`
      }
      if (unclassifiedScheduledDemand > 0) {
        note += `${note ? ' ' : ''}Some due equipment has no clear Daily/SDM classification; its mapped demand is excluded from the stocking target.`
      }

      return {
        bearingId,
        bearingCode,
        method,
        historyEvents: demandEvents,
        demandMonths: nonZeroMonths,
        historyYearsTracked: yearsWithHistory.length,
        sourceSafetyStock,
        shutdownDemand: history?.shutdown ?? 0,
        dailyPlannedDemand: history?.planned ?? 0,
        dailyUnplannedDemand: history?.unplanned ?? 0,
        totalHistoricalDemand: history?.total ?? 0,
        averageMonthlyDemand: annualModelAvailable && averageAnnualDemand !== null
          ? averageAnnualDemand / 12
          : insufficientMonthlyHistory ? null : average,
        averageAnnualDemand,
        annualDemandStandardDeviation: annualStandardDeviation,
        demandStandardDeviation: insufficientMonthlyHistory ? null : standardDeviation,
        leadTimeDays: leadTimeDays > 0 ? leadTimeDays : null,
        forecastDemandDuringLeadTime,
        safetyStock,
        recommendedSafetyStock,
        reorderPoint,
        stockingTarget,
        maximumStock,
        inventoryPosition,
        plannedDemand,
        scheduledDailyDemand,
        scheduledShutdownDemand,
        conditionalShutdownDemand,
        unclassifiedScheduledDemand,
        netProcurement,
        note,
      }
    })
}

export function getBearingPurchaseAlerts(results: SafetyStockResult[]): BearingPurchaseAlert[] {
  return results
    .filter((result) => result.netProcurement !== null && result.netProcurement > 0)
    .map((result) => ({
      ...result,
      alertStatus: result.inventoryPosition <= 0 ? 'stockout' : 'reorder',
    }))
}
