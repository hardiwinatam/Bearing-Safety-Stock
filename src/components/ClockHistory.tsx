import { useMemo, useState } from 'react'
import { useWorkspace } from '../context/useWorkspace'
import { usePageState } from '../lib/usePageState'
import { SearchField, SearchNotice } from './SearchField'
import { accountName } from '../lib/accounts'
import { cleanInitials, readInitials, rememberInitials } from '../lib/workOrderId'

const pageSize = 100

export function ClockHistory() {
  const { log, account } = useWorkspace()
  const [query, setQuery] = usePageState('clock:search', '')
  const [limit, setLimit] = useState(pageSize)
  const [initials, setInitials] = useState(readInitials)
  const entries = useMemo(() => [...log].reverse().map((entry) => {
    const time = new Date(entry.time)
    return {
      ...entry,
      day: time.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
      clock: time.toLocaleTimeString('en-GB'),
    }
  }), [log])
  const found = entries.filter((entry) =>
    `${entry.day} ${entry.clock} ${entry.text} ${entry.by} ${accountName(entry.by)}`.toLowerCase().includes(query.trim().toLowerCase()))

  return (
    <>
      <div className="page-heading module-heading">
        <div><div className="eyebrow">OPERATIONS <span className="eyebrow-line" /></div><h1>Clock history</h1><p>When each change was made on this device, newest on top.</p></div>
      </div>
      <section className="panel table-panel">
        <div className="table-toolbar">
          <div><h2>Changes on this device</h2><p>{found.length} of {entries.length} changes</p></div>
          <div className="table-tools">
            {!account && <label className="clock-initials">Your initials <input value={initials} placeholder="KN" autoComplete="off" onChange={(event) => {
              const next = cleanInitials(event.target.value)
              setInitials(next)
              rememberInitials(next)
            }} /></label>}
            <SearchField value={query} onChange={setQuery} placeholder="Search changes..." />
          </div>
        </div>
        <SearchNotice query={query} found={found.length} total={entries.length} noun="changes" onClear={() => setQuery('')} />
        <div className="table-scroll"><table className="data-table clock-table">
          <thead><tr><th>Date</th><th>Time</th><th>By</th><th>Change</th></tr></thead>
          <tbody>
            {found.slice(0, limit).map((entry, index) => <tr key={`${entry.time}-${index}`}>
              <td>{entry.day}</td><td><strong>{entry.clock}</strong></td><td>{[entry.by, accountName(entry.by)].filter(Boolean).join(' · ') || '—'}</td><td className="clock-change">{entry.text}</td>
            </tr>)}
            {!found.length && <tr><td className="empty-table" colSpan={4}>{query ? 'No matching changes found.' : 'No changes yet. Everything you add, edit, delete, complete or undo from now on appears here with its time.'}</td></tr>}
          </tbody>
        </table></div>
        <div className="table-footer"><span>Showing <strong>{Math.min(limit, found.length)}</strong> changes</span>
          {found.length > limit && <button className="link-button" onClick={() => setLimit(limit + pageSize)}>Show more</button>}
          <span>The last 1,000 changes are kept</span></div>
      </section>
    </>
  )
}
