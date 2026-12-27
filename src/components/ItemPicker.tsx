import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Plus, Search } from 'lucide-react'
import { searchItems, type NewItem, type PickItem } from '../lib/items'

const shownLimit = 6
/** Room that a full list of results needs. */
const listHeight = 330

interface ItemPickerProps {
  label: string
  /** What one item is called, such as "bearing". */
  noun: string
  items: PickItem[]
  /** ID of the chosen item. */
  value: string
  onChange: (id: string) => void
  required?: boolean
  /** Items to offer first, before anything is typed. */
  suggested?: PickItem[]
  /** Empties the field after each choice, for adding several items to a list. */
  clearOnPick?: boolean
  /** Saves a new item and returns an error, or an empty string when it was added and chosen. */
  onAdd?: (item: NewItem) => string
  /** False when a new item has no stock record yet. */
  addStock?: boolean
}

export function ItemPicker({
  label, noun, items, value, onChange, required, suggested = [], clearOnPick, onAdd, addStock = true,
}: ItemPickerProps) {
  const selected = items.find((item) => item.id === value)
  /** The typed text, or null while the field shows the chosen item. */
  const [typed, setTyped] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [opensUp, setOpensUp] = useState(false)
  const [active, setActive] = useState(0)
  const [adding, setAdding] = useState<{ name: string; quantity: string; location: string } | null>(null)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const listId = useId()

  const query = typed ?? ''
  const shownText = typed ?? selected?.name ?? value
  const found = query.trim()
    ? searchItems(items, query)
    : [...suggested, ...items.filter((item) => !suggested.includes(item))]
  const shown = found.slice(0, shownLimit)
  const exact = found.some((item) => item.name.toLowerCase() === query.trim().toLowerCase())
  const canAdd = Boolean(onAdd) && Boolean(query.trim()) && !exact
  const count = shown.length + (canAdd ? 1 : 0)
  const unfinished = Boolean(query.trim()) && !value

  useEffect(() => {
    inputRef.current?.setCustomValidity(unfinished ? `Choose a ${noun} from the search results.` : '')
  }, [unfinished, noun])

  function openList(input: HTMLInputElement) {
    const field = input.getBoundingClientRect()
    const form = input.closest('.record-modal')
    const frame = form?.getBoundingClientRect()
    // Near the bottom of a form the results open upwards, so they are not cut off.
    if (form && frame) setOpensUp(frame.bottom - field.bottom < listHeight && field.top - frame.top + form.scrollTop > listHeight)
    setActive(0)
    setOpen(true)
  }

  function pick(item: PickItem) {
    onChange(item.id)
    setTyped(clearOnPick ? '' : null)
    setOpen(false)
    setActive(0)
  }

  function startAdding() {
    setAdding({ name: query.trim(), quantity: '0', location: '' })
    setError('')
    setOpen(false)
  }

  function finishAdding() {
    if (!adding || !onAdd) return
    const issue = onAdd({ ...adding, quantity: adding.quantity.trim() ? Number(adding.quantity) : Number.NaN })
    setError(issue)
    if (issue) return
    setAdding(null)
    setTyped(clearOnPick ? '' : null)
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) openList(event.currentTarget)
      else if (count) setActive((current) => (current + (event.key === 'ArrowDown' ? 1 : count - 1)) % count)
    } else if (event.key === 'Enter' && open) {
      // Enter chooses here; it must not send the form.
      event.preventDefault()
      if (active < shown.length) pick(shown[active])
      else if (canAdd) startAdding()
    } else if (event.key === 'Escape' && open) {
      event.stopPropagation()
      setOpen(false)
    }
  }

  return (
    <div className="item-picker">
      <div className="item-picker-input">
        <Search size={13} aria-hidden="true" />
        <input
          ref={inputRef} type="text" role="combobox" autoComplete="off" required={required}
          aria-label={label} aria-expanded={open} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={open && count ? `${listId}-${active}` : undefined}
          placeholder={`Type to search a ${noun}`} value={shownText}
          onFocus={(event) => { openList(event.target); event.target.select() }}
          onClick={(event) => { if (!open) openList(event.currentTarget) }}
          onBlur={() => setOpen(false)}
          onChange={(event) => {
            setTyped(event.target.value)
            setAdding(null)
            openList(event.target)
            if (value) onChange('')
          }}
          onKeyDown={onKeyDown}
        />
        {/* Keeping the focus in the field lets a tap on a result count before the list closes. */}
        {open && <ul className={`item-picker-list ${opensUp ? 'opens-up' : ''}`} id={listId} role="listbox" aria-label={`${label} results`} onMouseDown={(event) => event.preventDefault()}>
          {shown.map((item, index) => <li
            key={item.id} id={`${listId}-${index}`} role="option" aria-selected={index === active}
            className={index === active ? 'is-active' : ''} onMouseEnter={() => setActive(index)} onClick={() => pick(item)}
          ><strong>{item.name}</strong><small>{item.detail}</small></li>)}
          {!shown.length && <li className="item-picker-note" role="presentation">No {noun} found{query.trim() ? ` for “${query.trim()}”` : ''}.</li>}
          {found.length > shown.length && <li className="item-picker-note" role="presentation">{found.length - shown.length} more. Type more of the name to narrow it down.</li>}
          {canAdd && <li
            id={`${listId}-${shown.length}`} role="option" aria-selected={active === shown.length}
            className={`item-picker-add ${active === shown.length ? 'is-active' : ''}`} onMouseEnter={() => setActive(shown.length)} onClick={startAdding}
          ><Plus size={13} /> Add new {noun} “{query.trim()}”</li>}
        </ul>}
      </div>
      {!open && !adding && selected && <small className="field-hint">{selected.detail}</small>}
      {!open && !adding && unfinished && <small className="field-hint item-picker-warning">Not chosen yet. Pick a result{onAdd ? ' or add it as new' : ''}.</small>}
      {adding && <div className="item-picker-new" role="group" aria-label={`Add new ${noun}`} onKeyDown={(event) => {
        if (event.key !== 'Enter' || event.target instanceof HTMLButtonElement) return
        event.preventDefault()
        finishAdding()
      }}>
        <strong>Add new {noun}</strong>
        <label className="form-field"><span>Name</span><input autoFocus value={adding.name} onChange={(event) => setAdding({ ...adding, name: event.target.value })} /></label>
        {addStock && <>
          <label className="form-field"><span>Already in stock</span><input type="number" min={0} step={1} value={adding.quantity} onChange={(event) => setAdding({ ...adding, quantity: event.target.value })} /></label>
          <label className="form-field"><span>Storage location</span><input value={adding.location} onChange={(event) => setAdding({ ...adding, location: event.target.value })} /></label>
          <small className="field-hint">Leave the quantity at 0 if you record its arrival as a Stock In transaction.</small>
        </>}
        {error && <div className="inline-message inline-error" role="alert">{error}</div>}
        <div className="item-picker-actions">
          <button type="button" className="button button-muted button-small" onClick={() => setAdding(null)}>Cancel</button>
          <button type="button" className="button button-primary button-small" onClick={finishAdding}><Plus size={13} /> Add {noun}</button>
        </div>
      </div>}
    </div>
  )
}
