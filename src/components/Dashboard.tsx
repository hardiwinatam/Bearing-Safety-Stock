import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle, ArrowRight, BellRing, Boxes, CircleDot, PackageCheck, ShieldAlert,
} from 'lucide-react'
import {
  Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { useWorkspace } from '../context/useWorkspace'
import { isInductionMotor } from '../lib/equipment'
import { OverhaulLists } from './OverhaulLists'
import { allAreas, bearingAreas, noArea } from '../lib/areas'
import { ListFilters } from './ListFilters'
import { allClasses, demandClasses } from '../lib/overhaulClasses'
import { filterList } from '../lib/listFilter'
import { SearchField } from './SearchField'
import { usePageState } from '../lib/usePageState'
import { calculateSafetyStock, getBearingPurchaseAlerts } from '../lib/safetyStock'
import type { SafetyStockResult } from '../lib/safetyStock'

type AlertFilter = 'all' | 'stockout' | 'reorder'

function coveragePercent(item: SafetyStockResult): number {
  if (!item.stockingTarget || item.stockingTarget <= 0) return 100
  return Math.max(0, Math.min(100, Math.round((item.inventoryPosition / item.stockingTarget) * 100)))
}

function formatQuantity(value: number | null): string {
  return value === null ? 'Review' : String(value)
}

/** Rows visible before scrolling; .stock-alert-scroll sets the matching height. */
const alertRowsInView = 8

export function Dashboard() {
  const { data } = useWorkspace()
  const [alertFilter, setAlertFilter] = usePageState<AlertFilter>('dashboard:alerts', 'all')
  const [search, setSearch] = usePageState('dashboard:search', '')
  const [savedArea, setArea] = usePageState('dashboard:area', allAreas)
  const [savedClass, setOverhaulClass] = usePageState('dashboard:class', allClasses)
  const areasByBearing = useMemo(() => bearingAreas(data), [data])
  const results = useMemo(() => calculateSafetyStock(data, '95%'), [data])
  const purchaseAlerts = useMemo(() => getBearingPurchaseAlerts(results), [results])
  const stockoutCount = purchaseAlerts.filter((item) => item.alertStatus === 'stockout').length
  const totalToProcure = purchaseAlerts.reduce((sum, item) => sum + (item.netProcurement ?? 0), 0)
  const dailyDemand = results.reduce((sum, item) => sum + item.scheduledDailyDemand, 0)
  const conditionalShutdownDemand = results.reduce((sum, item) => sum + item.conditionalShutdownDemand, 0)
  const gradeReviewDemand = results.reduce((sum, item) => sum + item.unclassifiedScheduledDemand, 0)
  const overdueDemand = results.reduce((sum, item) => sum + item.overdueDemand, 0)
  const overdueReviewDemand = results.reduce((sum, item) => sum + item.overdueReviewDemand, 0)
  const onHandTotal = (data.Inventory ?? []).reduce((sum, item) => sum + Math.max(0, Number(item['Quantity On Hand'] ?? 0) || 0), 0)
  const equipment = data.Equipment_Master ?? []
  const linkableMotors = new Set(equipment
    .filter((item) => isInductionMotor(item['Equipment Type']) && item['Operating Status'] !== 'Demolished')
    .map((item) => String(item['Equipment ID'] ?? '')))
  const motorPositions = (data.Bearing_Mapping ?? []).filter((item) => linkableMotors.has(String(item['Equipment ID'] ?? '')))
  const unlinkedPositions = motorPositions.filter((item) => {
    const bearingId = String(item['Bearing ID'] ?? '')
    return !bearingId || bearingId.startsWith('OBS-BRG-')
  }).length
  const inductionMotorCount = equipment.filter((item) => isInductionMotor(item['Equipment Type'])).length
  const cycloCount = equipment.filter((item) => String(item['Equipment Type'] ?? '').toLowerCase().includes('cyclo')).length
  const biereCount = equipment.filter((item) => String(item['Equipment Type'] ?? '').toLowerCase() === 'biere').length

  const sortedAlerts = [...purchaseAlerts].sort((left, right) =>
    Number(right.alertStatus === 'stockout') - Number(left.alertStatus === 'stockout')
      || coveragePercent(left) - coveragePercent(right)
      || (right.netProcurement ?? 0) - (left.netProcurement ?? 0)
      || left.bearingCode.localeCompare(right.bearingCode),
  )
  const areasOf = (item: SafetyStockResult) => areasByBearing.get(item.bearingId) ?? []
  const foundAlerts = sortedAlerts.filter((item) =>
    (alertFilter === 'all' || item.alertStatus === alertFilter)
    && item.bearingCode.toLowerCase().includes(search.trim().toLowerCase()),
  )
  const filter = filterList({ all: sortedAlerts, found: foundAlerts, areasOf, classesOf: demandClasses, area: savedArea, overhaulClass: savedClass })
  const { area, overhaulClass, shown: visibleAlerts } = filter
  const chartItems = sortedAlerts.slice(0, 8).map((item) => ({
    bearingCode: item.bearingCode,
    netStock: item.inventoryPosition,
    target: item.stockingTarget ?? 0,
    alertStatus: item.alertStatus,
  }))
  const trackerYears = Math.max(0, ...results.map((item) => item.historyYearsTracked))
  const alertTabs: Array<{ id: AlertFilter; label: string; count: number }> = [
    { id: 'all', label: 'Semua perlu tindakan', count: purchaseAlerts.length },
    { id: 'stockout', label: 'Stok kosong', count: stockoutCount },
    { id: 'reorder', label: 'Perlu pembelian', count: purchaseAlerts.length - stockoutCount },
  ]

  return (
    <>
      <div className="page-heading stock-dashboard-heading">
        <div>
          <div className="eyebrow">MCCI BEARING CONTROL <span className="eyebrow-line" /></div>
          <h1>Dashboard Safety Stock Bearing</h1>
          <p>Prioritas pembelian berdasarkan posisi stok, buffer safety stock, dan kebutuhan overhaul terjadwal.</p>
        </div>
        <div className="heading-actions">
          <span className={`stock-health-pill ${!results.length ? 'is-warning' : stockoutCount ? 'is-critical' : purchaseAlerts.length ? 'is-warning' : 'is-healthy'}`}>
            <i /> {!results.length ? 'Belum ada data stok' : stockoutCount ? `${stockoutCount} stok kosong` : purchaseAlerts.length ? `${purchaseAlerts.length} perlu pembelian` : 'Stok sesuai target'}
          </span>
          <Link className="button button-muted button-small" to="/purchase-list">Daftar pembelian</Link>
          <Link className="button button-primary button-small" to="/safety-stock">Buka analisis <ArrowRight size={14} /></Link>
        </div>
      </div>

      <section className="stock-kpi-grid" aria-label="Ringkasan kondisi bearing">
        <article className="stock-kpi-card">
          <div className="stock-kpi-icon blue"><Boxes size={18} /></div>
          <span>Kode bearing dalam stok</span><strong>{results.length}</strong><small>{onHandTotal.toLocaleString()} unit on hand</small>
        </article>
        <article className={`stock-kpi-card ${purchaseAlerts.length ? 'has-alert' : ''}`}>
          <div className="stock-kpi-icon orange"><BellRing size={18} /></div>
          <span>Perlu tindakan pembelian</span><strong>{purchaseAlerts.length}</strong><small>{totalToProcure.toLocaleString()} unit perlu dipenuhi</small>
        </article>
        <article className={`stock-kpi-card ${stockoutCount ? 'is-critical' : ''}`}>
          <div className="stock-kpi-icon red"><AlertTriangle size={18} /></div>
          <span>Posisi stok kosong / negatif</span><strong>{stockoutCount}</strong><small>Net stock position ≤ 0</small>
        </article>
        <article className="stock-kpi-card">
          <div className="stock-kpi-icon green"><PackageCheck size={18} /></div>
          <span>Kebutuhan Daily 12 bulan</span><strong>{dailyDemand}</strong><small>{overdueDemand ? `Termasuk ${overdueDemand} unit overhaul terlambat` : 'Unit bearing dari jadwal overhaul'}</small>
        </article>
        <article className="stock-kpi-card">
          <div className="stock-kpi-icon purple"><ShieldAlert size={18} /></div>
          <span>SDM menunggu jadwal shutdown</span><strong>{conditionalShutdownDemand}</strong><small>Belum dihitung sebagai pembelian terkonfirmasi</small>
        </article>
        <article className={`stock-kpi-card ${gradeReviewDemand ? 'has-alert' : ''}`}>
          <div className="stock-kpi-icon gray"><CircleDot size={18} /></div>
          <span>Demand perlu review grade</span><strong>{gradeReviewDemand}</strong><small>Tidak masuk target sampai diklasifikasi</small>
        </article>
      </section>

      <OverhaulLists />

      <div className="stock-dashboard-grid">
        <section className="panel stock-alert-panel">
          <div className="panel-heading stock-panel-heading">
            <div><h2><BellRing size={15} /> Peringatan stok bearing</h2><p>Alert pembelian muncul saat net stock position lebih rendah dari stock target.</p></div>
            <Link className="panel-link" to="/safety-stock">Detail safety stock <ArrowRight size={14} /></Link>
          </div>
          <div className="stock-alert-toolbar">
            <div className="stock-alert-tabs" role="tablist" aria-label="Filter peringatan stok">
              {alertTabs.map((tab) => <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={alertFilter === tab.id}
                className={alertFilter === tab.id ? 'active' : ''}
                onClick={() => setAlertFilter(tab.id)}
              >{tab.label}<b>{tab.count}</b></button>)}
            </div>
            <div className="panel-filters"><ListFilters indonesian filter={filter} onArea={setArea} onClass={setOverhaulClass} />
            <SearchField className="stock-search" iconSize={14} value={search} onChange={setSearch} placeholder="Cari kode bearing" /></div>
          </div>
          {area !== allAreas && <div className="search-notice" role="status"><span>{area === noArea ? 'Bearing yang belum terhubung ke motor dengan area.' : <>Bearing yang dipakai motor di <strong>{area}</strong>. Bearing bisa dipakai di area lain juga; angka stok dan kekurangan untuk semua area.</>}</span><button type="button" className="link-button" onClick={() => setArea(allAreas)}>Semua area</button></div>}
          {overhaulClass !== allClasses && <div className="search-notice" role="status"><span>{overhaulClass === 'none'
            ? 'Tidak ada overhaul terjadwal yang membutuhkan bearing ini; targetnya hanya dari buffer.'
            : 'Daily dan SDM mengikuti overhaul terjadwal yang membutuhkan bearing, sama seperti di halaman Safety stock.'}</span><button type="button" className="link-button" onClick={() => setOverhaulClass(allClasses)}>Semua Daily/SDM</button></div>}
          <div className="table-scroll stock-alert-scroll" key={`${alertFilter}|${area}|${overhaulClass}|${search}`} role="region" aria-label="Daftar peringatan stok" tabIndex={0}>
            <table className="data-table stock-alert-table">
              <thead><tr><th>STATUS</th><th>KODE BEARING</th><th>NET STOCK</th><th>STOCK TARGET</th><th>KEKURANGAN / BELI</th><th>CAKUPAN TARGET</th></tr></thead>
              <tbody>
                {visibleAlerts.map((item) => <tr key={item.bearingId}>
                  <td><span className={`status-pill ${item.alertStatus === 'stockout' ? 'status-overdue' : 'status-warning'}`}>{item.alertStatus === 'stockout' ? 'Stok kosong' : 'Perlu beli'}</span></td>
                  <td><strong>{item.bearingCode}</strong><span className="stock-alert-subtext">{item.note.includes('SDM demand is conditional') ? 'Demand SDM bersyarat; belum masuk target' : 'Di bawah target stok'}</span></td>
                  <td>{item.inventoryPosition}</td>
                  <td>{formatQuantity(item.stockingTarget)}</td>
                  <td><strong className="procurement-quantity">{formatQuantity(item.netProcurement)}</strong></td>
                  <td><div className="stock-coverage"><span><i style={{ width: `${coveragePercent(item)}%` }} /></span><b>{coveragePercent(item)}%</b></div></td>
                </tr>)}
                {visibleAlerts.length === 0 && <tr><td className="empty-table" colSpan={6}>{purchaseAlerts.length ? 'Tidak ada bearing yang cocok dengan filter.' : 'Tidak ada gap pembelian yang terhitung dari data saat ini.'}</td></tr>}
              </tbody>
            </table>
          </div>
          {visibleAlerts.length > alertRowsInView && <p className="stock-alert-more">{visibleAlerts.length} bearing · gulir tabel untuk melihat semuanya</p>}
        </section>

        <section className="panel stock-chart-panel">
          <div className="panel-heading"><div><h2>Stok vs target pembelian</h2><p>{chartItems.length ? 'Bearing dengan prioritas tindakan tertinggi' : 'Semua bearing yang memiliki data target'}</p></div></div>
          {chartItems.length ? <div className="stock-chart-wrap">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartItems} layout="vertical" margin={{ top: 4, right: 12, left: 8, bottom: 4 }} barGap={3}>
                <CartesianGrid stroke="#edf1f5" horizontal={false} />
                <XAxis type="number" axisLine={false} tickLine={false} tick={{ fill: '#8b97a5', fontSize: 10 }} allowDecimals={false} />
                <YAxis type="category" dataKey="bearingCode" width={104} axisLine={false} tickLine={false} tick={{ fill: '#5d7186', fontSize: 9 }} />
                <Tooltip formatter={(value, name) => [value, name === 'netStock' ? 'Net stock' : 'Stock target']} contentStyle={{ border: '1px solid #e6ebf0', borderRadius: 8, fontSize: 11 }} />
                <Bar dataKey="netStock" name="Net stock" fill="#e1a43b" radius={[0, 4, 4, 0]} barSize={9} />
                <Bar dataKey="target" name="Stock target" fill="#397dcc" radius={[0, 4, 4, 0]} barSize={9} />
              </BarChart>
            </ResponsiveContainer>
          </div> : <div className="stock-chart-empty"><PackageCheck size={23} /><strong>Tidak ada pembelian mendesak</strong><span>Impor data stok dan jadwal untuk menghitung perbandingan.</span></div>}
          <div className="stock-chart-legend"><span><i className="legend-stock" /> Net stock</span><span><i className="legend-target" /> Stock target</span></div>
        </section>
      </div>

      <section className="stock-demand-strip">
        <div><strong>Demand historis</strong><span>{trackerYears} tahun tracker digunakan dalam perhitungan buffer.</span></div>
        <div><strong>SDM belum terjadwal: {conditionalShutdownDemand}</strong><span>Masukkan tahun/tanggal shutdown untuk menjadikannya demand terkonfirmasi.</span></div>
        {overdueReviewDemand > 0 && <div><strong>Overhaul lama perlu dicek: {overdueReviewDemand} unit</strong><span>Jadwal lebih dari satu tahun lalu yang belum tercatat selesai. Belum masuk target.</span></div>}
        {unlinkedPositions > 0 && <div><strong>Belum terhubung ke stok: {unlinkedPositions.toLocaleString()} dari {motorPositions.length.toLocaleString()} posisi bearing</strong><span>Kode di data motor belum cocok dengan satu item stok, jadi kebutuhannya belum dihitung.</span></div>}
        <div><strong>Equipment sebagai konteks</strong><span>{equipment.length.toLocaleString()} equipment · {inductionMotorCount.toLocaleString()} induction motor · {cycloCount} Cyclo · {biereCount} Biere</span></div>
      </section>

      <div className="dashboard-disclaimer"><ShieldAlert size={15} /> Pembelian direkomendasikan saat net stock position &lt; stock target. Angka ini berasal dari workbook lokal dan tidak melakukan pemesanan otomatis; verifikasi ketersediaan fisik dan rekomendasi dengan tim terkait.</div>
    </>
  )
}
