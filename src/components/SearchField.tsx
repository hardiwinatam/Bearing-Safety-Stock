import { Search, X } from 'lucide-react'
import { allAreas, noArea } from '../lib/areas'
import { allClasses, className, type OverhaulClass } from '../lib/overhaulClasses'

interface SearchFieldProps {
  value: string
  onChange: (value: string) => void
  placeholder: string
  label?: string
  className?: string
  iconSize?: number
}

export function SearchField({ value, onChange, placeholder, label, className = 'search-field', iconSize = 16 }: SearchFieldProps) {
  return <div className={`${className} ${value ? 'is-searching' : ''}`}>
    <Search size={iconSize} aria-hidden="true" />
    <input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} aria-label={label ?? placeholder} />
    {value && <button type="button" className="search-clear" aria-label="Clear search" title="Clear search" onClick={() => onChange('')}><X size={13} /></button>}
  </div>
}

interface SearchNoticeProps {
  query: string
  area?: string
  /** `all`, or one of the overhaul classes. */
  overhaulClass?: string
  /** True for bearings: the area is that of the motors that use them, and the class that of their demand. */
  forBearings?: boolean
  found: number
  total: number
  noun: string
  onClear: () => void
}

/** Says that a search or a filter is still on, so that a short list is not taken for missing data. */
export function SearchNotice({ query, area = allAreas, overhaulClass = allClasses, forBearings = false, found, total, noun, onClear }: SearchNoticeProps) {
  const search = query.trim()
  const filters = [
    ...(area === allAreas ? [] : [area === noArea ? 'no area' : `area ${area}`]),
    ...(overhaulClass === allClasses ? [] : [className(overhaulClass as OverhaulClass)]),
  ].join(' · ')
  if (!search && !filters) return null
  return <div className="search-notice" role="status">
    <span>
      {search && <>Search is on for <strong>“{search}”</strong></>}{search && filters && ' in '}{filters && <>{!search && 'Showing '}<strong>{filters}</strong></>}: {found.toLocaleString('en-US')} of {total.toLocaleString('en-US')} {noun} shown.
      {area !== allAreas && forBearings && (area === noArea
        ? ' These bearings are not linked to a motor with an area.'
        : ` These are the bearings used by motors in ${area}. A bearing can be used in other areas too, and the stock is shared.`)}
      {overhaulClass !== allClasses && forBearings && (overhaulClass === 'none'
        ? ' No overhaul in the planning window needs these bearings.'
        : ' Daily and SDM follow the scheduled overhauls that need the bearing, as on the Safety stock page.')}
    </span>
    <button type="button" className="link-button" onClick={onClear}>{filters ? 'Show all' : 'Clear search'}</button>
  </div>
}
