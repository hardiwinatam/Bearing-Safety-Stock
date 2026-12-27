import { Search, X } from 'lucide-react'
import { noArea } from '../lib/areas'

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
  /** Chosen area, or empty for all. */
  area?: string
  /** True when the area is that of the motors that use a bearing. */
  areaOfUse?: boolean
  found: number
  total: number
  noun: string
  onClear: () => void
}

/** Says that a search or an area is still on, so that a short list is not taken for missing data. */
export function SearchNotice({ query, area = '', areaOfUse = false, found, total, noun, onClear }: SearchNoticeProps) {
  const search = query.trim()
  if (!search && !area) return null
  return <div className="search-notice" role="status">
    <span>
      {search && <>Search is on for <strong>“{search}”</strong></>}{search && area && ' in '}{area && <>{!search && 'Showing '}<strong>{area === noArea ? 'no area' : `area ${area}`}</strong></>}: {found.toLocaleString('en-US')} of {total.toLocaleString('en-US')} {noun} shown.
      {area && areaOfUse && (area === noArea
        ? ' These bearings are not linked to a motor with an area.'
        : ` These are the bearings used by motors in ${area}. A bearing can be used in other areas too, and the stock is shared.`)}
    </span>
    <button type="button" className="link-button" onClick={onClear}>{area ? 'Show all' : 'Clear search'}</button>
  </div>
}
