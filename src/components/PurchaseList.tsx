import { useMemo, useState, type FormEvent } from 'react'
import { PackageCheck, Printer, ShoppingCart, X } from 'lucide-react'
import { useWorkspace } from '../context/useWorkspace'
import { accountName } from '../lib/accounts'
import { allAreas, noArea } from '../lib/areas'
import { filterList } from '../lib/listFilter'
import { allClasses, className, type OverhaulClass } from '../lib/overhaulClasses'
import { purchaseLists, receiveOrder, recordOrders, type PurchaseItem } from '../lib/purchasing'
import { usePageState } from '../lib/usePageState'
import { localDateValue } from '../lib/values'
import { readInitials } from '../lib/workOrderId'
import { ListFilters } from './ListFilters'
import { SearchField, SearchNotice } from './SearchField'

interface Dialog {
  kind: 'order' | 'receive'
  item: PurchaseItem
  quantity: string
  date: string
  remarks: string
}

const sum = (items: PurchaseItem[], column: 'toBuy' | 'onOrder'): number => items.reduce((total, item) => total + item[column], 0)

/** Prints what to buy, records what was ordered, and puts deliveries in stock. */
export function PurchaseList() {
  const { data, account, setSheetsRows } = useWorkspace()
  const [query, setQuery] = usePageState('purchase:search', '')
  const [savedArea, setArea] = usePageState('purchase:area', allAreas)
  const [savedClass, setOverhaulClass] = usePageState('purchase:class', allClasses)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const lists = useMemo(() => purchaseLists(data), [data])
  const wanted = query.trim().toLowerCase()
  const matches = (item: PurchaseItem) => item.name.toLowerCase().includes(wanted)
  const filter = filterList({
    all: [...lists.toBuy, ...lists.onOrder], found: lists.toBuy.filter(matches),
    areasOf: (item) => item.areas, classesOf: (item) => item.classes, area: savedArea, overhaulClass: savedClass,
  })
  const { area, overhaulClass, shown: toBuy } = filter
  const onOrder = lists.onOrder.filter((item) => matches(item) && filter.shows(item))
  const today = localDateValue()
  const printedBy = accountName(account) || account || readInitials()

  function openDialog(kind: Dialog['kind'], item: PurchaseItem) {
    setDialog({ kind, item, quantity: String(kind === 'order' ? item.toBuy : item.onOrder), date: today, remarks: '' })
    setError('')
    setSuccess('')
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!dialog) return
    const { kind, item, date, remarks } = dialog
    const quantity = Number(dialog.quantity)
    const result = kind === 'order'
      ? recordOrders(data, [{ bearingId: item.bearingId, quantity }])
      : receiveOrder(data, { bearingId: item.bearingId, quantity, date, remarks })
    if (!result.updates) {
      setError(result.error)
      return
    }
    setSheetsRows(result.updates, `${kind === 'order' ? 'Order recorded' : 'Order received'}: ${quantity} × ${item.name}`)
    const left = Math.max(0, item.onOrder - quantity)
    setSuccess(kind === 'order'
      ? `${quantity} × ${item.name} is on order now. Choose Receive order when it arrives.`
      : `${quantity} × ${item.name} is in stock now, with a Stock In record.${left ? ` ${left} still on order.` : ''}`)
    setDialog(null)
  }

  function orderAll() {
    if (!window.confirm(`Mark all ${toBuy.length} bearings in this list (${sum(toBuy, 'toBuy')} units) as ordered?`)) return
    const result = recordOrders(data, toBuy.map((item) => ({ bearingId: item.bearingId, quantity: item.toBuy })))
    setError(result.error)
    if (!result.updates) return
    setSheetsRows(result.updates, `Order recorded: ${toBuy.length} bearings, ${sum(toBuy, 'toBuy')} units`)
    setSuccess(`${toBuy.length} bearings are on order now. Choose Receive order when they arrive.`)
  }

  return <>
    <div className="page-heading module-heading">
      <div>
        <div className="eyebrow">WAREHOUSE <span className="eyebrow-line" /></div><h1>Purchase list</h1>
        <p>Bearings to buy to reach the stock target, and orders that still have to arrive.</p>
        <p className="print-only">MCCI Electrical Section · {new Date(`${today}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}{printedBy && ` · Printed by ${printedBy}`}{area !== allAreas && ` · ${area === noArea ? 'No area' : `Used in ${area}`}`}{overhaulClass !== allClasses && ` · ${className(overhaulClass as OverhaulClass)}`}{wanted && ` · Search: ${query.trim()}`}</p>
      </div>
      <div className="heading-actions"><button className="button button-primary" disabled={!toBuy.length} onClick={() => window.print()}><Printer size={16} /> Print purchase list</button></div>
    </div>
    {error && !dialog && <div className="inline-message inline-error" role="alert">{error}</div>}
    {success && <div className="inline-message inline-success" role="status">{success}<button onClick={() => setSuccess('')} aria-label="Dismiss"><X size={14} /></button></div>}
    <section className="panel table-panel purchase-panel">
      <div className="table-toolbar">
        <div><h2>To buy</h2><p>{toBuy.length} bearings · {sum(toBuy, 'toBuy')} units</p></div>
        <div className="table-tools">
          <ListFilters filter={filter} onArea={setArea} onClass={setOverhaulClass} />
          <SearchField value={query} onChange={setQuery} placeholder="Search bearings..." />
          <button className="button button-muted button-small" disabled={!toBuy.length} onClick={orderAll}><ShoppingCart size={14} /> Mark all as ordered</button>
        </div>
      </div>
      <SearchNotice query={query} area={area} overhaulClass={overhaulClass} forBearings found={toBuy.length} total={lists.toBuy.length} noun="bearings to buy" onClear={() => { setQuery(''); setArea(allAreas); setOverhaulClass(allClasses) }} />
      <div className="table-scroll"><table className="data-table purchase-table">
        <thead><tr><th>No.</th><th>Bearing</th><th>Buy</th><th>In stock</th><th>On order</th><th>Stock target</th><th>Used in</th><th className="print-only">Remarks</th><th className="row-actions">ACTIONS</th></tr></thead>
        <tbody>{toBuy.map((item, index) => <tr key={item.bearingId}>
          <td>{index + 1}</td><td><strong>{item.name}</strong></td><td><strong className="buy-quantity">{item.toBuy}</strong></td><td>{item.onHand}</td><td>{item.onOrder || '—'}</td><td>{item.target ?? '—'}</td><td>{item.areas.join(', ') || '—'}</td><td className="print-only purchase-remarks" />
          <td className="row-actions"><button className="complete-action" onClick={() => openDialog('order', item)}><ShoppingCart size={12} /> Ordered</button></td>
        </tr>)}
        {!toBuy.length && <tr><td className="empty-table" colSpan={9}>{lists.toBuy.length ? 'No matching bearings found.' : 'Nothing to buy. Every bearing reaches its stock target.'}</td></tr>}</tbody>
      </table></div>
    </section>
    <section className="panel table-panel purchase-orders">
      <div className="table-toolbar"><div><h2>On order</h2><p>{onOrder.length} bearings · {sum(onOrder, 'onOrder')} units</p></div></div>
      <div className="table-scroll"><table className="data-table purchase-table">
        <thead><tr><th>Bearing</th><th>On order</th><th>In stock</th><th>Used in</th><th className="row-actions">ACTIONS</th></tr></thead>
        <tbody>{onOrder.map((item) => <tr key={item.bearingId}>
          <td><strong>{item.name}</strong></td><td><strong>{item.onOrder}</strong></td><td>{item.onHand}</td><td>{item.areas.join(', ') || '—'}</td>
          <td className="row-actions"><button className="complete-action" onClick={() => openDialog('receive', item)}><PackageCheck size={12} /> Receive order</button></td>
        </tr>)}
        {!onOrder.length && <tr><td className="empty-table" colSpan={5}>{lists.onOrder.length ? 'No matching orders found.' : 'No open orders. Choose Ordered on a bearing above after you order it.'}</td></tr>}</tbody>
      </table></div>
    </section>
    {dialog && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDialog(null) }}>
      <form className="record-modal purchase-modal" onSubmit={save}>
        <div className="modal-header"><div><span className="eyebrow">{dialog.kind === 'order' ? 'PURCHASE' : 'DELIVERY'}</span><h2>{dialog.kind === 'order' ? 'Record order' : 'Receive order'}</h2></div><button type="button" className="icon-button light" onClick={() => setDialog(null)} aria-label="Close"><X size={18} /></button></div>
        <p className="completion-explainer"><strong>{dialog.item.name}</strong> · {dialog.kind === 'order' ? `${dialog.item.toBuy} to buy` : `${dialog.item.onOrder} on order. If only a part arrived, enter that number; the rest stays on order.`}</p>
        <div className="form-grid">
          <label className="form-field"><span>{dialog.kind === 'order' ? 'Quantity ordered' : 'Quantity received'}<i>*</i></span><input type="number" min={1} step={1} required autoFocus value={dialog.quantity} onChange={(event) => setDialog({ ...dialog, quantity: event.target.value })} /></label>
          {dialog.kind === 'receive' && <>
            <label className="form-field"><span>Date received<i>*</i></span><input type="date" required value={dialog.date} onChange={(event) => setDialog({ ...dialog, date: event.target.value })} /></label>
            <label className="form-field wide-field"><span>Remarks</span><textarea rows={2} placeholder="For example the PO number" value={dialog.remarks} onChange={(event) => setDialog({ ...dialog, remarks: event.target.value })} /></label>
          </>}
        </div>
        {error && <div className="inline-message inline-error" role="alert">{error}</div>}
        <div className="modal-footer"><span>Fields marked <i>*</i> are required</span><button type="button" className="button button-muted" onClick={() => setDialog(null)}>Cancel</button><button className="button button-primary" type="submit">{dialog.kind === 'order' ? 'Save order' : 'Put in stock'}</button></div>
      </form>
    </div>}
  </>
}
