import { Search, X } from 'lucide-react'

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

/** Says that a search is still on, so that a short list is not taken for missing data. */
export function SearchNotice({ query, found, total, noun, onClear }: { query: string; found: number; total: number; noun: string; onClear: () => void }) {
  if (!query.trim()) return null
  return <div className="search-notice" role="status">
    <span>Search is on for <strong>“{query.trim()}”</strong>: {found.toLocaleString('en-US')} of {total.toLocaleString('en-US')} {noun} shown.</span>
    <button type="button" className="link-button" onClick={onClear}>Clear search</button>
  </div>
}
