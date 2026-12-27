import { Fragment, useMemo, useState } from 'react'
import { Calculator, ChevronDown, ChevronRight, Info, RotateCcw, ShieldCheck } from 'lucide-react'
import { useWorkspace } from '../context/useWorkspace'
import { bearingAreas, countAreas, inArea, noArea } from '../lib/areas'
import { SearchField } from './SearchField'
import { usePageState } from '../lib/usePageState'
import { calculateSafetyStock, serviceFactors } from '../lib/safetyStock'
import { isInductionMotor } from '../lib/equipment'
import type { DataRow } from '../types'

const serviceLevels = Object.keys(serviceFactors) as Array<keyof typeof serviceFactors>

interface BearingEquipmentUse {
  equipment: DataRow
  positions: string[]
  quantityPerOverhaul: number
  verificationStatuses: string[]
  events: DataRow[]
  schedules: DataRow[]
}

function quantity(value: number | null): string {
  return value === null ? '—' : String(value)
}

export function SafetyStockPanel() {
  const { data } = useWorkspace()
  const [serviceLevel, setServiceLevel] = useState<keyof typeof serviceFactors>('95%')
  const [expandedBearingId, setExpandedBearingId] = useState('')
  const [expandedEquipmentId, setExpandedEquipmentId] = useState('')
  const [search, setSearch] = usePageState('safety:search', '')
  const [stockFilter, setStockFilter] = usePageState('safety:stock', 'all')
  const [savedArea, setAreaFilter] = usePageState('safety:area', 'all')
  const [demandFilter, setDemandFilter] = usePageState('safety:demand', 'all')
  const calculations = useMemo(() => calculateSafetyStock(data, serviceLevel), [data, serviceLevel])
  const equipmentUsesByBearing = useMemo(() => {
    const equipmentById = new Map((data.Equipment_Master ?? [])
      .map((equipment) => [String(equipment['Equipment ID'] ?? ''), equipment]))
    const bearingCodeById = new Map((data.Bearing_Master ?? [])
      .map((bearing) => [String(bearing['Bearing ID'] ?? ''), String(bearing['Bearing Code'] ?? '')]))
    const usesByBearing = new Map<string, Map<string, BearingEquipmentUse>>()
    for (const mapping of data.Bearing_Mapping ?? []) {
      const bearingId = String(mapping['Bearing ID'] ?? '')
      const equipmentId = String(mapping['Equipment ID'] ?? '')
      const equipment = equipmentById.get(equipmentId)
      const identification = String(mapping['Identification Status'] ?? '').toLowerCase()
      const verification = String(mapping['Verification Status'] ?? '').toLowerCase()
      const positionQuantity = Number(mapping['Quantity per Position'] ?? 0)
      if (!bearingId || bearingId.startsWith('OBS-BRG-') || !equipment
        || !isInductionMotor(equipment['Equipment Type'])
        || identification === 'unidentified' || verification === 'rejected'
        || !Number.isFinite(positionQuantity) || positionQuantity <= 0) continue
      const usesByEquipment = usesByBearing.get(bearingId) ?? new Map<string, BearingEquipmentUse>()
      const use = usesByEquipment.get(equipmentId) ?? {
        equipment,
        positions: [],
        quantityPerOverhaul: 0,
        verificationStatuses: [],
        events: [],
        schedules: [],
      }
      const position = String(mapping['Bearing Position'] ?? '').trim()
      const status = String(mapping['Verification Status'] ?? '').trim()
      if (position && !use.positions.includes(position)) use.positions.push(position)
      if (status && !use.verificationStatuses.includes(status)) use.verificationStatuses.push(status)
      use.quantityPerOverhaul += positionQuantity
      usesByEquipment.set(equipmentId, use)
      usesByBearing.set(bearingId, usesByEquipment)
    }

    for (const event of data.Maintenance_History ?? []) {
      if (!String(event['Maintenance Type'] ?? '').toLowerCase().includes('overhaul')) continue
      const equipmentId = String(event['Equipment ID'] ?? '')
      const eventBearingCode = String(event['Bearing Code'] ?? '').trim()
      for (const [bearingId, usesByEquipment] of usesByBearing) {
        if (eventBearingCode && eventBearingCode !== bearingCodeById.get(bearingId)) continue
        const use = usesByEquipment.get(equipmentId)
        if (use) use.events.push(event)
      }
    }
    for (const schedule of data.Overhaul_Schedule ?? []) {
      const equipmentId = String(schedule['Equipment ID'] ?? '')
      for (const usesByEquipment of usesByBearing.values()) {
        const use = usesByEquipment.get(equipmentId)
        if (use) use.schedules.push(schedule)
      }
    }
    return new Map([...usesByBearing.entries()].map(([bearingId, usesByEquipment]) => [
      bearingId,
      [...usesByEquipment.values()].sort((left, right) =>
        String(left.equipment['Equipment Tag'] ?? '').localeCompare(String(right.equipment['Equipment Tag'] ?? '')),
      ),
    ]))
  }, [data])
  const areasByBearing = useMemo(() => bearingAreas(data), [data])
  const areasOf = (item: { bearingId: string }) => areasByBearing.get(item.bearingId) ?? []
  const sortedCalculations = [...calculations].sort((left, right) =>
    (right.netProcurement ?? -1) - (left.netProcurement ?? -1)
      || left.bearingCode.localeCompare(right.bearingCode),
  )
  const normalizedSearch = search.trim().toLowerCase()
  const foundCalculations = sortedCalculations.filter((item) => {
    const equipmentUses = equipmentUsesByBearing.get(item.bearingId) ?? []
    const matchesSearch = !normalizedSearch
      || item.bearingCode.toLowerCase().includes(normalizedSearch)
      || equipmentUses.some((use) => [
        use.equipment['Equipment Tag'],
        use.equipment['Equipment Name'],
        use.equipment['Equipment ID'],
        use.equipment['Location / Plant Area'],
        use.equipment['Motor Grade'],
        use.equipment.Manufacturer,
        use.equipment.Model,
        ...use.positions,
      ].some((value) => String(value ?? '').toLowerCase().includes(normalizedSearch)))
    const matchesStock = stockFilter === 'all'
      || (stockFilter === 'purchase' && (item.netProcurement ?? 0) > 0)
      || (stockFilter === 'stockout' && item.inventoryKnown && item.inventoryPosition <= 0)
      || (stockFilter === 'healthy' && item.netProcurement === 0)
      || (stockFilter === 'review' && item.netProcurement === null)
    const matchesDemand = demandFilter === 'all'
      || (demandFilter === 'daily' && item.scheduledDailyDemand > 0)
      || (demandFilter === 'sdm' && item.scheduledShutdownDemand + item.conditionalShutdownDemand > 0)
      || (demandFilter === 'grade-review' && item.unclassifiedScheduledDemand > 0)
    return matchesSearch && matchesStock && matchesDemand
  })
  const areaOptions = countAreas(foundCalculations.map(areasOf), calculations.map(areasOf))
  // The remembered area may be gone after an import.
  const areaFilter = areaOptions.some((option) => option.area === savedArea) ? savedArea : 'all'
  const filteredCalculations = foundCalculations.filter((item) => inArea(areasOf(item), areaFilter))
  const dailyDemand = filteredCalculations.reduce((sum, item) => sum + item.scheduledDailyDemand, 0)
  const shutdownDemand = filteredCalculations.reduce((sum, item) => sum + item.scheduledShutdownDemand, 0)
  const conditionalShutdownDemand = filteredCalculations.reduce((sum, item) => sum + item.conditionalShutdownDemand, 0)
  const unclassifiedDemand = filteredCalculations.reduce((sum, item) => sum + item.unclassifiedScheduledDemand, 0)
  const overdueDemand = filteredCalculations.reduce((sum, item) => sum + item.overdueDemand, 0)
  const overdueReviewDemand = filteredCalculations.reduce((sum, item) => sum + item.overdueReviewDemand, 0)
  const procurementGaps = filteredCalculations.filter((item) => (item.netProcurement ?? 0) > 0).length
  const historyYears = Math.max(0, ...filteredCalculations.map((item) => item.historyYearsTracked))
  const attentionNotes = filteredCalculations.filter((item) =>
    item.note && ((item.netProcurement ?? 0) > 0 || item.conditionalShutdownDemand > 0 || item.unclassifiedScheduledDemand > 0),
  ).slice(0, 20)

  return (
    <section className="panel safety-analysis">
      <div className="safety-heading">
        <div>
          <span className="eyebrow">BEARING STOCK PLANNING <span className="eyebrow-line" /></span>
          <h2>Overhaul-driven safety stock</h2>
          <p>Each induction-motor overhaul consumes its mapped bearings. Open a bearing to see its motor list, then select a motor for its specifications and overhaul details.</p>
        </div>
        <label className="service-level"><span>Service level</span><select value={serviceLevel} onChange={(event) => {
          const level = serviceLevels.find((item) => item === event.target.value)
          if (level) setServiceLevel(level)
        }}>{serviceLevels.map((level) => <option key={level} value={level}>{level} · Z {serviceFactors[level].toFixed(3)}</option>)}</select></label>
      </div>
      <div className="safety-summary">
        <div><span>Bearing stock codes shown</span><strong>{filteredCalculations.length}</strong></div>
        <div><span>Daily demand in planning window</span><strong>{dailyDemand}</strong></div>
        <div><span>SDM demand with shutdown planned</span><strong>{shutdownDemand}</strong></div>
        <div><span>SDM waiting for shutdown schedule</span><strong className={conditionalShutdownDemand ? 'safety-warning' : ''}>{conditionalShutdownDemand}</strong></div>
        <div><span>Due demand needing grade review</span><strong className={unclassifiedDemand ? 'safety-warning' : ''}>{unclassifiedDemand}</strong></div>
        <div><span>Overdue demand (in target)</span><strong className={overdueDemand ? 'safety-warning' : ''}>{overdueDemand}</strong></div>
        <div><span>Old overhauls to check (not in target)</span><strong className={overdueReviewDemand ? 'safety-warning' : ''}>{overdueReviewDemand}</strong></div>
        <div><span>Stock codes below target</span><strong className={procurementGaps ? 'safety-warning' : ''}>{procurementGaps}</strong></div>
        <div><span>Tracker years available</span><strong>{historyYears}</strong></div>
      </div>
      <div className="safety-formula"><Calculator size={16} /><span><strong>Model buffer:</strong> ceil(Z × sample standard deviation of annual overhaul demand across tracked years). <strong>Recommended buffer:</strong> the higher of the model and Bearing Stock safety stock. <strong>Stock target:</strong> buffer + mapped Daily and shutdown-confirmed overhaul demand in the planning window. Overdue overhauls stay in the target until they are completed or cancelled; those planned before last year are listed separately for checking. Exact dates use a rolling 12-month window; year-only schedules use their current/next calendar year without an assumed date. SDM without a planned shutdown stays conditional. Supplier lead time is not in the source workbook, so the annual buffer is not represented as a lead-time reorder point.</span></div>
      <div className="safety-filter-bar">
        <SearchField className="safety-search" iconSize={14} value={search} onChange={setSearch} placeholder="Kode bearing, tag motor, nama, atau ID" label="Cari kode bearing atau motor" />
        <label><span>Kondisi stok</span><select className={stockFilter === 'all' ? '' : 'is-filtering'} value={stockFilter} onChange={(event) => setStockFilter(event.target.value)}>
          <option value="all">Semua kondisi</option>
          <option value="purchase">Perlu pembelian</option>
          <option value="stockout">Stok kosong / negatif</option>
          <option value="healthy">Sesuai target</option>
          <option value="review">Perlu review data</option>
        </select></label>
        <label><span>Area motor</span><select className={areaFilter === 'all' ? '' : 'is-filtering'} value={areaFilter} onChange={(event) => setAreaFilter(event.target.value)}>
          <option value="all">Semua area ({foundCalculations.length})</option>
          {areaOptions.map(({ area, count }) => <option key={area} value={area}>{area === noArea ? 'Tanpa area' : area} ({count})</option>)}
        </select></label>
        <label><span>Demand</span><select className={demandFilter === 'all' ? '' : 'is-filtering'} value={demandFilter} onChange={(event) => setDemandFilter(event.target.value)}>
          <option value="all">Semua demand</option>
          <option value="daily">Daily</option>
          <option value="sdm">SDM</option>
          <option value="grade-review">Grade review</option>
        </select></label>
        <div className="safety-filter-result" aria-live="polite"><strong>{filteredCalculations.length} / {calculations.length} kode</strong><small>{areaFilter === 'all' || areaFilter === noArea ? 'Ringkasan dan tabel mengikuti filter' : `Dipakai motor di ${areaFilter}; stok dan angka untuk semua area`}</small></div>
        <button
          type="button"
          className={`safety-filter-reset ${search || stockFilter !== 'all' || areaFilter !== 'all' || demandFilter !== 'all' ? 'is-filtering' : ''}`}
          disabled={!search && stockFilter === 'all' && areaFilter === 'all' && demandFilter === 'all'}
          onClick={() => {
            setSearch('')
            setStockFilter('all')
            setAreaFilter('all')
            setDemandFilter('all')
            setExpandedBearingId('')
          }}
        ><RotateCcw size={13} /> Reset</button>
      </div>
      <div className="table-scroll"><table className="data-table safety-table"><thead><tr>
        <th>BEARING CODE</th><th>TO PROCURE</th><th>NET STOCK POSITION</th><th>OVERHAUL HISTORY</th><th>AVG / YEAR</th>
        <th>DAILY DUE</th><th>SDM CONFIRMED</th><th>SDM CONDITIONAL</th><th>CLASS REVIEW</th><th>SOURCE BUFFER</th>
        <th>MODEL BUFFER</th><th>RECOMMENDED BUFFER</th><th>STOCK TARGET</th>
      </tr></thead><tbody>
        {filteredCalculations.map((item) => {
          const equipmentUses = equipmentUsesByBearing.get(item.bearingId) ?? []
          const isExpanded = expandedBearingId === item.bearingId
          return <Fragment key={item.bearingId}>
            <tr>
              <td>
                <button
                  type="button"
                  className="bearing-detail-toggle"
                  aria-expanded={isExpanded}
                  aria-label={`${isExpanded ? 'Hide' : 'Show'} motors and overhaul events for ${item.bearingCode}`}
                  onClick={() => {
                    setExpandedBearingId(isExpanded ? '' : item.bearingId)
                    setExpandedEquipmentId('')
                  }}
                >
                  {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  <span><strong>{item.bearingCode || '—'}</strong><small>{equipmentUses.length} motor pengguna</small></span>
                </button>
              </td>
              <td><strong>{item.netProcurement === null ? 'Review data' : item.netProcurement}</strong></td>
              <td>{item.inventoryKnown ? item.inventoryPosition : 'Unknown'}</td>
              <td>{item.historyEvents} events · {item.historyYearsTracked} years <span className="cell-muted">{item.method}</span></td>
              <td>{item.averageAnnualDemand?.toFixed(2) ?? '—'}</td>
              <td>{item.scheduledDailyDemand}</td>
              <td>{item.scheduledShutdownDemand}</td>
              <td className={item.conditionalShutdownDemand ? 'safety-warning' : ''}>{item.conditionalShutdownDemand}</td>
              <td className={item.unclassifiedScheduledDemand ? 'safety-warning' : ''}>{item.unclassifiedScheduledDemand}</td>
              <td>{quantity(item.sourceSafetyStock)}</td>
              <td>{quantity(item.safetyStock)}</td>
              <td>{quantity(item.recommendedSafetyStock)}</td>
              <td>{quantity(item.stockingTarget)}</td>
            </tr>
            {isExpanded && <tr className="bearing-detail-row">
              <td colSpan={13}>
                <div className="bearing-detail-content">
                  <div className="bearing-detail-heading">
                    <div><strong>{item.bearingCode}</strong><span>Pilih motor untuk melihat spesifikasi, posisi bearing, dan rincian overhaul.</span></div>
                    <span>{equipmentUses.length} motor terpetakan</span>
                  </div>
                  {equipmentUses.length ? <div className="bearing-user-list">
                    {equipmentUses.map((use) => {
                      const equipment = use.equipment
                      const equipmentId = String(equipment['Equipment ID'] ?? '')
                      const isEquipmentExpanded = expandedEquipmentId === equipmentId
                      const schedules = use.schedules.filter((schedule) =>
                        !['completed', 'cancelled'].includes(String(schedule['Schedule Status'] ?? '').toLowerCase()),
                      )
                      return <article className="bearing-user-card" key={String(equipment['Equipment ID'])}>
                        <button
                          type="button"
                          className="bearing-user-toggle"
                          aria-expanded={isEquipmentExpanded}
                          aria-controls={`bearing-motor-${equipmentId}`}
                          onClick={() => setExpandedEquipmentId(isEquipmentExpanded ? '' : equipmentId)}
                        >
                          {isEquipmentExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                          <span>
                            <strong>{String(equipment['Equipment Tag'] || equipment['Equipment Name'] || equipmentId)}</strong>
                            <small>{String(equipment['Equipment Name'] || 'Nama tidak tercatat')}</small>
                          </span>
                        </button>
                        {isEquipmentExpanded && <div className="bearing-user-description" id={`bearing-motor-${equipmentId}`}>
                          <div className="bearing-user-header">
                            <div>
                              <strong>Deskripsi motor</strong>
                              <span>{[equipment.Manufacturer, equipment.Model].map((value) => String(value ?? '').trim()).filter(Boolean).join(' ') || 'Spesifikasi tidak tercatat'} · {equipmentId || 'ID tidak tercatat'} · {String(equipment['Location / Plant Area'] || 'Area tidak tercatat')} · Grade {String(equipment['Motor Grade'] || 'review')}</span>
                            </div>
                            <div className="bearing-user-positions">
                              {use.positions.map((position) => <span key={position}>{position}</span>)}
                              {use.verificationStatuses.map((status) => <small key={status}>{status}</small>)}
                            </div>
                          </div>
                          <div className="bearing-user-timeline">
                            <div>
                              <strong>Event overhaul tercatat ({use.events.length}) · {use.quantityPerOverhaul} bearing/event</strong>
                              {use.events.length ? <ul>
                                {use.events.map((event, eventIndex) => <li key={String(event['History ID'] || `${equipmentId}-${eventIndex}`)}>
                                  <b>{String(event['Maintenance Year'] || event['Maintenance Date'] || 'Tahun tidak tersedia')} · {Number(event['Quantity Replaced'] ?? 0) > 0 ? Number(event['Quantity Replaced']) : use.quantityPerOverhaul} unit</b>
                                  <span>{String(event['Maintenance Category'] || 'Kategori tidak tercatat')}</span>
                                  <small>{String(event['History Source'] || 'Sumber tidak tercatat')}{event.Remarks ? ` · ${String(event.Remarks)}` : ''}</small>
                                </li>)}
                              </ul> : <span className="bearing-user-empty">Belum ada histori overhaul terhubung ke motor ini.</span>}
                            </div>
                            <div className="bearing-next-events">
                              <strong>Jadwal overhaul berikutnya</strong>
                              {schedules.length ? schedules.map((schedule) => <span key={String(schedule['Schedule ID'])}>
                                {String(schedule['Overhaul Class'] || 'Grade review')} · {String(schedule['Next Overhaul Date'] || schedule['Next Overhaul Year'] || 'Tahun belum tercatat')}
                                {String(schedule['Overhaul Class'] ?? '') === 'SDM' && !schedule['Planned Shutdown'] ? ' · menunggu shutdown' : ''}
                              </span>) : <span className="bearing-user-empty">Tidak ada jadwal aktif.</span>}
                            </div>
                          </div>
                        </div>}
                      </article>
                    })}
                  </div> : <div className="bearing-user-empty bearing-no-users">Belum ada mapping induction motor untuk bearing ini.</div>}
                </div>
              </td>
            </tr>}
          </Fragment>
        })}
        {filteredCalculations.length === 0 && <tr><td className="empty-table" colSpan={13}>{calculations.length === 0 ? 'Import the company workbooks to analyze stocked bearing codes and overhaul demand.' : 'Tidak ada bearing yang cocok dengan filter.'}</td></tr>}
      </tbody></table></div>
      <div className="safety-notes">{attentionNotes.map((item) => <div key={item.bearingId}><Info size={13} /><span><strong>{item.bearingCode}:</strong> {item.note}</span></div>)}</div>
      <div className="safety-disclaimer"><ShieldCheck size={14} /> Mapped stock-bearing codes contribute even while verification is pending so the forecast does not silently omit known positions. Confirm pending links before purchase. Schedule class comes from Motor Grade (A variants = SDM; B/C/D variants = Daily); unsupported or missing grades are excluded until reviewed. Unidentified OBS labels are excluded; SDM is not counted as committed demand until its shutdown year/date is entered.</div>
    </section>
  )
}
