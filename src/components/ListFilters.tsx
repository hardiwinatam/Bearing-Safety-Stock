import { MapPin, Wrench } from 'lucide-react'
import { allAreas, noArea } from '../lib/areas'
import type { ListFilter } from '../lib/listFilter'
import { allClasses, className } from '../lib/overhaulClasses'

interface ListFiltersProps {
  filter: Pick<ListFilter<never>, 'area' | 'overhaulClass' | 'areaOptions' | 'classOptions' | 'areaTotal' | 'classTotal'>
  onArea: (value: string) => void
  onClass: (value: string) => void
  indonesian?: boolean
}

const number = (value: number): string => value.toLocaleString('en-US')

/** Chooses one plant area, and Daily or SDM. The number beside each choice is how many records it has. */
export function ListFilters({ filter, onArea, onClass, indonesian = false }: ListFiltersProps) {
  return <>
    {filter.areaOptions.some((option) => option.area !== noArea) && <label className={`list-filter ${filter.area === allAreas ? '' : 'is-filtering'}`}>
      <MapPin size={14} aria-hidden="true" />
      <select value={filter.area} onChange={(event) => onArea(event.target.value)} aria-label="Area">
        <option value={allAreas}>{indonesian ? 'Semua area' : 'All areas'} ({number(filter.areaTotal)})</option>
        {filter.areaOptions.map(({ area, count }) => <option key={area} value={area}>
          {area === noArea ? indonesian ? 'Tanpa area' : 'No area' : area} ({number(count)})
        </option>)}
      </select>
    </label>}
    {filter.classOptions.length > 0 && <label className={`list-filter ${filter.overhaulClass === allClasses ? '' : 'is-filtering'}`}>
      <Wrench size={13} aria-hidden="true" />
      <select value={filter.overhaulClass} onChange={(event) => onClass(event.target.value)} aria-label="Daily / SDM">
        <option value={allClasses}>{indonesian ? 'Semua Daily/SDM' : 'All Daily/SDM'} ({number(filter.classTotal)})</option>
        {filter.classOptions.map(({ value, count }) => <option key={value} value={value}>{className(value, indonesian)} ({number(count)})</option>)}
      </select>
    </label>}
  </>
}
