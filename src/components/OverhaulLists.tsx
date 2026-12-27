import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, CalendarClock, ClipboardList, Plus, Wrench } from 'lucide-react'
import { useWorkspace } from '../context/useWorkspace'
import { isInductionMotor } from '../lib/equipment'
import { daysText, firstListedYear, motorOverhauls, todaysOverhauls, type MotorOverhaul, type TodayOverhaul } from '../lib/upcomingOverhauls'
import { exactDate } from '../lib/safetyStock'
import { usePageState } from '../lib/usePageState'
import { localDateValue } from '../lib/values'
import { missingForOrder } from '../lib/workOrders'
import type { DataRow } from '../types'
import type { OrderRequest } from './ModulePage'
import { allAreas, areaName } from '../lib/areas'
import { filterList } from '../lib/listFilter'
import { allClasses, readClass } from '../lib/overhaulClasses'
import { ListFilters } from './ListFilters'
import { SearchField } from './SearchField'

const pageSize = 6

const text = (value: unknown): string => String(value ?? '').trim()

function dateText(date: string): string {
  return new Date(`${date}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}

function placeOf(motor?: DataRow): string {
  return [motor?.['Equipment Name'], motor?.['Location / Plant Area']].map(text).filter(Boolean).join(' · ')
}

/** Today's overhauls from the work orders, and the next ones worked out from the maintenance history. */
export function OverhaulLists() {
  const { data } = useWorkspace()
  const [search, setSearch] = usePageState('dashboard:overhaul-search', '')
  const [savedArea, setArea] = usePageState('dashboard:overhaul-area', allAreas)
  const [savedClass, setOverhaulClass] = usePageState('dashboard:overhaul-class', allClasses)
  const [limit, setLimit] = useState(pageSize)
  const today = localDateValue()
  const now = useMemo(() => todaysOverhauls(data, today), [data, today])
  const upcoming = useMemo(() => motorOverhauls(data, today), [data, today])
  const equipment = useMemo(
    () => new Map((data.Equipment_Master ?? []).map((row) => [text(row['Equipment ID']), row])),
    [data.Equipment_Master],
  )
  const wanted = search.trim().toLowerCase()
  const matching = upcoming.filter(({ equipment: motor, order, dueYear }) =>
    `${text(motor['Equipment Tag'])} ${placeOf(motor)} ${text(order?.['Work Order ID'])} ${dueYear ?? ''}`.toLowerCase().includes(wanted))
  const filter = filterList({
    all: upcoming, found: matching, area: savedArea, overhaulClass: savedClass,
    areasOf: ({ equipment: motor }) => [areaName(motor['Location / Plant Area'])].filter(Boolean),
    classesOf: (item) => [readClass(item.overhaulClass)],
  })
  const found = filter.shown

  function todayRow({ order, date }: TodayOverhaul) {
    const id = text(order['Work Order ID'])
    const motor = equipment.get(text(order['Equipment ID']))
    const request: OrderRequest = { openOrder: id }
    return <li key={id}><Link to="/work-orders" state={request} aria-label={`Buka work order ${id}`}>
      <span className="overhaul-motor"><strong>{text(motor?.['Equipment Tag']) || text(order['Equipment ID']) || '—'}</strong><small>{placeOf(motor) || text(order['Maintenance Category'])}</small></span>
      <span className="overhaul-order">{id}<small>{dateText(date)}</small></span>
      <span className="overhaul-state">
        <span className={`status-pill ${date < today ? 'status-overdue' : 'status-today'}`}>{daysText(date, today)}</span>
        {missingForOrder(data, order).length > 0 && <span className="status-pill status-warning">Stok bearing kurang</span>}
      </span>
      <ArrowRight size={13} aria-hidden="true" />
    </Link></li>
  }

  function motorRow({ equipment: motor, order, lastYear, dueYear, dueDate, overhaulClass }: MotorOverhaul) {
    const equipmentId = text(motor['Equipment ID'])
    const tag = text(motor['Equipment Tag']) || equipmentId
    const planned = exactDate(order?.['Planned Date'])
    const request: OrderRequest = order ? { openOrder: text(order['Work Order ID']) } : { newOrderDate: '', equipmentId }
    const content = <>
      <span className="overhaul-motor"><strong>{tag}</strong><small>{[placeOf(motor), overhaulClass === 'Grade review' ? 'grade perlu dicek' : overhaulClass].filter(Boolean).join(' · ')}</small></span>
      <span className="overhaul-order">{dueDate ? dateText(dueDate) : dueYear ? `Jatuh tempo ${dueYear}` : 'Tidak ada jadwal'}<small>{lastYear ? `Terakhir ${lastYear}` : 'Belum ada riwayat'}</small></span>
      <span className="overhaul-state">
        {order
          ? <><span className="status-pill status-today">{planned ? dateText(planned) : 'Belum ada tanggal'}</span><small>{text(order['Work Order ID'])}</small></>
          : isInductionMotor(motor['Equipment Type']) && <span className="overhaul-new"><Plus size={11} /> Work order</span>}
      </span>
    </>
    return <li key={equipmentId}>{order || isInductionMotor(motor['Equipment Type'])
      ? <Link to="/work-orders" state={request} aria-label={order ? `Buka work order untuk ${tag}` : `Buat work order untuk ${tag}`}>{content}<ArrowRight size={13} aria-hidden="true" /></Link>
      : <div className="overhaul-row">{content}</div>}</li>
  }

  const newToday: OrderRequest = { newOrderDate: today }
  return <div className="overhaul-lists">
    <section className="panel" aria-label="Project overhaul hari ini">
      <div className="panel-heading stock-panel-heading">
        <div><h2><Wrench size={15} /> Project overhaul hari ini <b>{now.length}</b></h2><p>Dari work order overhaul untuk hari ini dan yang terlambat.</p></div>
        <Link className="button button-primary button-small" to="/work-orders" state={newToday}><Plus size={13} /> Tambah</Link>
      </div>
      {now.length ? <ul>{now.map(todayRow)}</ul> : <div className="overhaul-empty"><ClipboardList size={18} /> Belum ada overhaul untuk hari ini.</div>}
    </section>
    <section className="panel" aria-label="Overhaul mendatang">
      <div className="panel-heading stock-panel-heading">
        <div><h2><CalendarClock size={15} /> Overhaul mendatang <b>{found.length}</b></h2><p>Jatuh tempo mulai {firstListedYear}, dihitung dari maintenance history dan cycle setiap motor.</p></div>
      </div>
      <div className="panel-filters"><ListFilters indonesian filter={filter} onArea={(next) => { setArea(next); setLimit(pageSize) }} onClass={(next) => { setOverhaulClass(next); setLimit(pageSize) }} />
        <SearchField className="stock-search" iconSize={14} value={search} onChange={setSearch} placeholder="Cari motor atau tahun" /></div>
      {found.length ? <ul>{found.slice(0, limit).map(motorRow)}</ul>
        : <div className="overhaul-empty"><ClipboardList size={18} /> {upcoming.length ? 'Tidak ada motor yang cocok.' : 'Tidak ada overhaul di daftar ini.'}</div>}
      {found.length > limit && <div className="overhaul-more"><button className="link-button" onClick={() => setLimit(limit + 20)}>Tampilkan lebih banyak ({found.length - limit} lagi)</button></div>}
    </section>
  </div>
}
