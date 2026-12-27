import { MapPin } from 'lucide-react'
import { allAreas, noArea, type AreaOption } from '../lib/areas'

interface AreaFilterProps {
  value: string
  onChange: (value: string) => void
  options: AreaOption[]
  total: number
  indonesian?: boolean
}

/** Chooses one plant area. The number beside each area is how many records it has. */
export function AreaFilter({ value, onChange, options, total, indonesian = false }: AreaFilterProps) {
  return <label className={`area-filter ${value === allAreas ? '' : 'is-filtering'}`}>
    <MapPin size={14} aria-hidden="true" />
    <select value={value} onChange={(event) => onChange(event.target.value)} aria-label="Area">
      <option value={allAreas}>{indonesian ? 'Semua area' : 'All areas'} ({total.toLocaleString('en-US')})</option>
      {options.map(({ area, count }) => <option key={area} value={area}>
        {area === noArea ? indonesian ? 'Tanpa area' : 'No area' : area} ({count.toLocaleString('en-US')})
      </option>)}
    </select>
  </label>
}
