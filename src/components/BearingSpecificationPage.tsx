import { useMemo } from 'react'
import { useWorkspace } from '../context/useWorkspace'
import { bearingMappingDefinition, bearingMasterDefinition } from '../data/sheets'
import type { DataRow } from '../types'
import { allAreas, areaFinder } from '../lib/areas'
import { filterList } from '../lib/listFilter'
import { allClasses, classFinder } from '../lib/overhaulClasses'
import { ListFilters } from './ListFilters'
import { SearchField, SearchNotice } from './SearchField'
import { usePageState } from '../lib/usePageState'
import { ModulePage } from './ModulePage'

type View = 'equipment' | 'assignments' | 'catalog'

const value = (row: DataRow | undefined, key: string): string => String(row?.[key] ?? '')

export function BearingSpecificationPage() {
  const { data } = useWorkspace()
  const [view, setView] = usePageState<View>('specification:view', 'equipment')
  const [query, setQuery] = usePageState('specification:search', '')
  const [savedArea, setArea] = usePageState('specification:area', allAreas)
  const [savedClass, setOverhaulClass] = usePageState('specification:class', allClasses)
  const links = useMemo(() => {
    const equipmentById = new Map((data.Equipment_Master ?? []).map((row) => [value(row, 'Equipment ID'), row]))
    const bearingById = new Map((data.Bearing_Master ?? []).map((row) => [value(row, 'Bearing ID'), row]))
    const areasOf = areaFinder(data, 'Bearing_Mapping')
    const classesOf = classFinder(data, 'Bearing_Mapping')
    return (data.Bearing_Mapping ?? []).map((mapping) => ({
      mapping,
      equipment: equipmentById.get(value(mapping, 'Equipment ID')),
      bearing: bearingById.get(value(mapping, 'Bearing ID')),
      areas: areasOf?.(mapping) ?? [],
      classes: classesOf?.(mapping) ?? [],
    }))
  }, [data])
  const found = useMemo(() => links.filter(({ mapping, equipment, bearing }) =>
    [mapping, equipment, bearing].some((row) =>
      row && Object.values(row).some((cell) => String(cell ?? '').toLowerCase().includes(query.trim().toLowerCase())),
    ),
  ), [links, query])
  const filter = filterList({
    all: links, found, areasOf: (link) => link.areas, classesOf: (link) => link.classes, area: savedArea, overhaulClass: savedClass,
  })
  const specifications = filter.shown

  return (
    <>
      <div className="page-heading module-heading">
        <div><div className="eyebrow">MASTER DATA <span className="eyebrow-line" /></div><h1>Bearing Specification</h1><p>Connect each equipment bearing position to one reusable bearing master specification.</p></div>
      </div>
      <div className="filter-bar">
        <div className="filter-title"><strong>Specification views</strong><span>Relational bearing data</span></div>
        <div className="heading-actions">
          <button className={`button ${view === 'equipment' ? 'button-primary' : 'button-muted'} button-small`} onClick={() => setView('equipment')}>By equipment</button>
          <button className={`button ${view === 'assignments' ? 'button-primary' : 'button-muted'} button-small`} onClick={() => setView('assignments')}>Manage assignments</button>
          <button className={`button ${view === 'catalog' ? 'button-primary' : 'button-muted'} button-small`} onClick={() => setView('catalog')}>Manage master catalog</button>
        </div>
      </div>
      {view === 'equipment' && <section className="panel table-panel">
        <div className="table-toolbar">
          <div><h2>Equipment bearing specifications</h2><p>{specifications.length} of {(data.Bearing_Mapping ?? []).length} equipment-position links</p></div>
          <div className="table-tools"><ListFilters filter={filter} onArea={setArea} onClass={setOverhaulClass} /><SearchField value={query} onChange={setQuery} placeholder="Search equipment or bearing..." /></div>
        </div>
        <SearchNotice query={query} found={specifications.length} total={(data.Bearing_Mapping ?? []).length} noun="links" area={filter.area} overhaulClass={filter.overhaulClass} onClear={() => { setQuery(''); setArea(allAreas); setOverhaulClass(allClasses) }} />
        <div className="table-scroll"><table className="data-table register-table">
          <thead><tr><th>EQUIPMENT ID</th><th>EQUIPMENT</th><th>TYPE</th><th>POSITION</th><th>BEARING CODE</th><th>BRAND</th><th>BEARING TYPE</th><th>BORE / OD / WIDTH</th><th>CLEARANCE</th><th>IDENTIFICATION</th><th>VERIFICATION</th></tr></thead>
          <tbody>{specifications.map(({ mapping, equipment, bearing }) => <tr key={value(mapping, 'Mapping ID')}>
            <td><strong>{value(mapping, 'Equipment ID') || '—'}</strong></td>
            <td>{value(equipment, 'Equipment Tag') || value(equipment, 'Equipment Name') || '—'}<span className="cell-muted">{value(equipment, 'Equipment Name')}</span></td>
            <td>{value(equipment, 'Equipment Type') || '—'}</td>
            <td>{value(mapping, 'Bearing Position') || '—'}</td>
            <td><strong>{value(bearing, 'Bearing Code') || value(mapping, 'Remarks') || 'Unidentified'}</strong></td>
            <td>{value(bearing, 'Manufacturer') || '—'}</td>
            <td>{value(bearing, 'Bearing Type') || '—'}</td>
            <td>{[value(bearing, 'Bore (mm)'), value(bearing, 'Outer Diameter (mm)'), value(bearing, 'Width (mm)')].map((item) => item || '—').join(' / ')}</td>
            <td>{value(bearing, 'Clearance') || '—'}</td>
            <td>{value(mapping, 'Identification Status') || '—'}</td>
            <td>{value(mapping, 'Verification Status') || '—'}</td>
          </tr>)}
          {specifications.length === 0 && <tr><td className="empty-table" colSpan={11}>{links.length ? 'No matching specifications found.' : 'No equipment bearing specifications have been added.'}</td></tr>}</tbody>
        </table></div>
        <div className="table-footer"><span>Each row links an equipment position to a bearing master record.</span><span>Shared bearing codes are stored once in the master catalog.</span></div>
      </section>}
      {view === 'assignments' && <ModulePage definition={bearingMappingDefinition} embedded />}
      {view === 'catalog' && <ModulePage definition={bearingMasterDefinition} embedded />}
    </>
  )
}
