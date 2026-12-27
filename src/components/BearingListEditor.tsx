import { useMemo } from 'react'
import { RotateCcw, Trash2 } from 'lucide-react'
import { formatBearingList, parseBearingList, type BearingListItem } from '../lib/bearingList'
import { motorBearings } from '../lib/workOrders'
import { addBearing, bearingItems } from '../lib/items'
import { ItemPicker } from './ItemPicker'
import type { WorkbookData } from '../types'

interface BearingListEditorProps {
  data: WorkbookData
  equipmentId: string
  /** The stored list. Blank follows the motor's own bearings. */
  value: string
  onChange: (value: string) => void
  /** Saves a bearing that was not in the app yet. */
  onAddBearing: (updates: Partial<WorkbookData>, label: string) => void
}

export function BearingListEditor({ data, equipmentId, value, onChange, onAddBearing }: BearingListEditorProps) {
  const motor = useMemo(() => motorBearings(data, equipmentId), [data, equipmentId])
  const list = parseBearingList(value)
  const items: BearingListItem[] = list.items ?? motor.items
  const stock = useMemo(() => bearingItems(data, 'stocked'), [data])
  const stockById = new Map(stock.map((item) => [item.id, item]))
  // Offer bearings of the same basic number first, such as 6308 ZZC3 and 6308 ZZCM for a motor that says 6308 ZZ.
  const basicNumbers = motor.unresolved
    .map((item) => item.label.replace(/\s/g, '').match(/^[A-Z]*\d+/i)?.[0].toLowerCase())
    .filter((number): number is string => Boolean(number))
  const choices = stock.filter((item) => !items.some((listed) => listed.bearingId === item.id))
  const similar = choices.filter((item) => {
    const number = item.name.replace(/\s/g, '').match(/^[A-Z]*\d+/i)?.[0].toLowerCase()
    return number !== undefined && basicNumbers.includes(number)
  })
  const update = (next: BearingListItem[]) => onChange(formatBearingList(next))

  return (
    <div className="completion-bearing-list bearing-list-editor">
      <strong>Bearings for this overhaul</strong>
      <span className="field-hint">These are taken out of stock when you complete the overhaul. Remove what you don&apos;t need, or add another bearing.</span>
      {list.error && <div className="inline-message inline-error" role="alert">{list.error}</div>}
      {!list.items && motor.unresolved.length > 0 && <div className="inline-message inline-warning" role="status">
        Choose the stock bearing for: {motor.unresolved.map((item) => `${item.position}${item.label ? ` (${item.label})` : ' (unknown)'}`).join(', ')}
      </div>}
      {items.map((item) => {
        const inStock = stockById.get(item.bearingId)
        const code = inStock?.name ?? item.bearingId
        return <div className="bearing-list-row" key={item.bearingId}>
          <span>{code}<small className={!inStock || (inStock.free ?? 0) < item.quantity ? 'is-short' : ''}>{inStock?.detail ?? 'No stock record'}</small></span>
          <input
            type="number" min={1} step={1} required aria-label={`Quantity of ${code}`} value={item.quantity}
            onChange={(event) => {
              const quantity = Math.floor(Number(event.target.value))
              if (quantity >= 1) update(items.map((other) => other === item ? { ...item, quantity } : other))
            }}
          />
          <button type="button" className="icon-button light" aria-label={`Remove ${code}`} title="Remove" onClick={() => update(items.filter((other) => other !== item))}><Trash2 size={14} /></button>
        </div>
      })}
      {items.length === 0 && <span className="field-hint">{list.items ? 'No bearings will be taken out of stock.' : 'No bearing is listed yet.'}</span>}
      <div className="bearing-list-add">
        <ItemPicker
          label="Bearing to add" noun="bearing" items={choices} suggested={similar} value="" clearOnPick
          onChange={(id) => { if (id) update([...items, { bearingId: id, quantity: 1 }]) }}
          onAdd={(item) => {
            const result = addBearing(data, item)
            if (!result.updates) return result.error
            onAddBearing(result.updates, `Bearing “${item.name.trim()}” added`)
            update([...items, { bearingId: result.id, quantity: 1 }])
            return ''
          }}
        />
        {list.items && <button type="button" className="button button-muted button-small" onClick={() => onChange('')}><RotateCcw size={13} /> Use motor list</button>}
      </div>
    </div>
  )
}
