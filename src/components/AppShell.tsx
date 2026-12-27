import { useMemo, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import {
  Activity, AlertTriangle, ArrowDownToLine, ArrowRight, ArrowUpFromLine, Bell, Boxes, Cable, CalendarClock,
  ChartNoAxesCombined, CircleDot, ClipboardList, Clock, FileSpreadsheet,
  Factory, GitBranch, History, LayoutDashboard, LockKeyhole, Menu, ScanSearch, Settings,
  ShieldCheck, Undo2, X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { sheetDefinitions } from '../data/sheets'
import { useWorkspace } from '../context/useWorkspace'
import { calculateSafetyStock, getBearingPurchaseAlerts } from '../lib/safetyStock'

const iconMap: Record<string, LucideIcon> = {
  factory: Factory,
  settings: Settings,
  'circle-dot': CircleDot,
  'git-branch': GitBranch,
  'scan-search': ScanSearch,
  boxes: Boxes,
  'arrow-left-right': Activity,
  history: History,
  'calendar-clock': CalendarClock,
  'clipboard-list': ClipboardList,
  box: Boxes,
  cable: Cable,
  'chart-no-axes-combined': ChartNoAxesCombined,
}

function publishedOn(version: string): string {
  return new Date(version).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function AppShell() {
  const {
    data, dirty, sourceName, persistenceError, replaceWorkbook, markExported,
    builtInVersion, newerVersion, loadNewest, lock, edited, undo, undoLabel,
  } = useWorkspace()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [noticeError, setNoticeError] = useState(false)
  const [working, setWorking] = useState(false)
  const [undoCount, setUndoCount] = useState(0)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const location = useLocation()
  const purchaseAlerts = useMemo(() =>
    getBearingPurchaseAlerts(calculateSafetyStock(data, '95%')).sort((left, right) =>
      Number(right.alertStatus === 'stockout') - Number(left.alertStatus === 'stockout')
        || (right.netProcurement ?? 0) - (left.netProcurement ?? 0),
    ),
  [data])
  const activeDefinition = sheetDefinitions.find((definition) => location.pathname === `/${definition.path}`)
  const masterData = sheetDefinitions.filter((definition) => definition.section === 'master')
  const operations = sheetDefinitions.filter((definition) => definition.section === 'operations')
  const analysis = sheetDefinitions.filter((definition) => definition.section === 'analysis')

  async function importFiles(fileList?: FileList | null) {
    const files = Array.from(fileList ?? [])
    if (!files.length) return
    const fileNames = files.map((file) => file.name).join(', ')
    if (sourceName !== 'No company workbook loaded' && !window.confirm(`Replace the current workspace with ${files.length === 1 ? `“${fileNames}”` : `${files.length} selected workbooks`}? Changes on this device that you have not exported will be lost.`)) {
      if (inputRef.current) inputRef.current.value = ''
      return
    }
    setWorking(true)
    setNotice('')
    try {
      if (files.length === 1) {
        const { readWorkbook } = await import('../lib/workbook')
        const imported = await readWorkbook(files[0])
        replaceWorkbook(imported, files[0].name)
        setNoticeError(false)
        setNotice(`Imported ${files[0].name} successfully. The data is saved on this device only.`)
        return
      }
      const { readCompanySources } = await import('../lib/companyImport')
      const imported = await readCompanySources(files)
      replaceWorkbook(imported.data, 'MCCI source workbooks')
      setNoticeError(false)
      setNotice([imported.summary, ...imported.warnings, 'The data is saved on this device only.'].join(' '))
    } catch (error) {
      setNoticeError(true)
      setNotice(error instanceof Error ? error.message : 'Unable to read this workbook.')
    } finally {
      setWorking(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  function loadNewestData() {
    if (window.confirm('Load the team data? The data and changes saved only on this device will be lost. Export them first if you need them.')) void loadNewest()
  }

  function undoLastChange() {
    if (!window.confirm(`Undo the last change on this device?\n\n${undoLabel}`)) return
    undo()
    setNoticeError(false)
    setNotice(`Undone: ${undoLabel}`)
    setUndoCount((count) => count + 1)
  }

  function lockDevice() {
    if (window.confirm(edited
      ? 'Lock this device? Your changes stay saved here, and the password is needed to see them again.'
      : 'Lock this device? The password is needed to open the data again.')) lock()
  }

  async function exportFile() {
    try {
      const { downloadWorkbook } = await import('../lib/workbook')
      downloadWorkbook(data)
      markExported()
      setNoticeError(false)
      setNotice('Updated workbook downloaded. Other devices see these changes after this workbook is published with the website.')
    } catch (error) {
      setNoticeError(true)
      setNotice(error instanceof Error ? error.message : 'Unable to export the workbook.')
    }
  }

  async function exportTemplate() {
    try {
      const { downloadTemplate } = await import('../lib/workbook')
      downloadTemplate()
      setNoticeError(false)
      setNotice('Blank workbook template downloaded. Import approved company records to begin.')
    } catch (error) {
      setNoticeError(true)
      setNotice(error instanceof Error ? error.message : 'Unable to create the workbook template.')
    }
  }

  const nav = (
    <>
      <div className="brand">
        <div className="brand-mark"><Activity size={20} /></div>
        <div><strong>MCCI</strong><span>BEARING MANAGEMENT</span></div>
      </div>
      <div className="sidebar-label">WORKSPACE</div>
      <NavLink to="/" end className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} onClick={() => setMobileOpen(false)}>
        <LayoutDashboard size={17} /> <span>Dashboard</span>
      </NavLink>
      <div className="sidebar-label section-label">MASTER DATA</div>
      {masterData.filter((definition) => definition.name === 'Equipment_Master').map((definition) => {
        const Icon = iconMap[definition.icon] ?? Settings
        return <NavLink key={definition.name} to={`/${definition.path}`} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} onClick={() => setMobileOpen(false)}>
          <Icon size={17} /> <span>{definition.label}</span>
        </NavLink>
      })}
      <NavLink to="/bearing-specification" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} onClick={() => setMobileOpen(false)}>
        <CircleDot size={17} /> <span>Bearing Specification</span>
      </NavLink>
      {masterData.filter((definition) => definition.name !== 'Equipment_Master').map((definition) => {
        const Icon = iconMap[definition.icon] ?? Settings
        return <NavLink key={definition.name} to={`/${definition.path}`} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} onClick={() => setMobileOpen(false)}>
          <Icon size={17} /> <span>{definition.label}</span>
        </NavLink>
      })}
      <div className="sidebar-label section-label">OPERATIONS</div>
      {operations.map((definition) => {
        const Icon = iconMap[definition.icon] ?? Settings
        return <NavLink key={definition.name} to={`/${definition.path}`} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} onClick={() => setMobileOpen(false)}>
          <Icon size={17} /> <span>{definition.label}</span>
        </NavLink>
      })}
      <NavLink to="/clock-history" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} onClick={() => setMobileOpen(false)}>
        <Clock size={17} /> <span>Clock history</span>
      </NavLink>
      <div className="sidebar-label section-label">ANALYSIS</div>
      {analysis.map((definition) => {
        const Icon = iconMap[definition.icon] ?? Settings
        return <NavLink key={definition.name} to={`/${definition.path}`} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} onClick={() => setMobileOpen(false)}>
          <Icon size={17} /> <span>{definition.label}</span>
        </NavLink>
      })}
      <NavLink to="/reports" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} onClick={() => setMobileOpen(false)}>
        <FileSpreadsheet size={17} /> <span>Reports</span>
      </NavLink>
      <div className="sidebar-footer">
        <div className="privacy-badge"><ShieldCheck size={16} /><span>{builtInVersion ? 'Password-locked data' : 'Data on this device only'}</span></div>
        <div className="sidebar-version">MCCI Electrical Section <span>v1.0 · Company workbook required</span></div>
      </div>
    </>
  )

  return (
    <div className="app-shell">
      {mobileOpen && <button className="mobile-backdrop" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
      <aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
        <button className="mobile-close" aria-label="Close navigation" onClick={() => setMobileOpen(false)}><X size={20} /></button>
        {nav}
      </aside>
      <div className="main-column">
        <header className="topbar">
          <button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobileOpen(true)}><Menu size={20} /></button>
          <div className="breadcrumbs"><span>Electrical Section</span><span className="crumb-slash">/</span><strong>{activeDefinition?.label ?? (location.pathname === '/bearing-specification' ? 'Bearing Specification' : location.pathname === '/clock-history' ? 'Clock history' : location.pathname === '/reports' ? 'Reports' : 'Dashboard')}</strong></div>
          <div className="top-actions">
            <div className="sync-status">
              <span className={`status-dot ${edited || !builtInVersion ? 'status-local' : ''}`} />
              {builtInVersion && !edited ? `Data from ${publishedOn(builtInVersion)}` : 'Changes on this device only'}
            </div>
            <div className="notification-wrap">
              <button
                className={`icon-button notification-button ${purchaseAlerts.length ? 'has-alerts' : ''}`}
                aria-label={`Bearing stock notifications: ${purchaseAlerts.length} require procurement`}
                aria-expanded={notificationsOpen}
                onClick={() => setNotificationsOpen((open) => !open)}
              >
                <Bell size={18} />{purchaseAlerts.length > 0 && <span className="notification-count">{purchaseAlerts.length > 99 ? '99+' : purchaseAlerts.length}</span>}
              </button>
              {notificationsOpen && <div className="notification-popover" role="dialog" aria-label="Bearing stock notifications">
                <div className="notification-popover-heading">
                  <div><strong>Notifikasi stok bearing</strong><span>{purchaseAlerts.length} bearing perlu tindakan</span></div>
                  <button className="icon-button light" aria-label="Tutup notifikasi" onClick={() => setNotificationsOpen(false)}><X size={14} /></button>
                </div>
                {purchaseAlerts.length ? <div className="notification-list">
                  {purchaseAlerts.slice(0, 6).map((alert) => <Link
                    key={alert.bearingId}
                    className="notification-item"
                    to="/safety-stock"
                    onClick={() => setNotificationsOpen(false)}
                  >
                    <span className={`notification-item-icon ${alert.alertStatus}`}><AlertTriangle size={14} /></span>
                    <span className="notification-item-copy">
                      <strong>{alert.bearingCode}</strong>
                      <small>{alert.alertStatus === 'stockout' ? 'Stok kosong' : 'Di bawah target'} · perlu {alert.netProcurement} unit</small>
                    </span>
                    <span className="notification-item-arrow">›</span>
                  </Link>)}
                </div> : <div className="notification-empty">Belum ada gap pembelian yang terhitung dari data saat ini.</div>}
                <Link className="notification-footer-link" to="/safety-stock" onClick={() => setNotificationsOpen(false)}>Buka analisis safety stock <ArrowRight size={13} /></Link>
              </div>}
            </div>
            {builtInVersion || newerVersion
              ? <button className="profile-chip profile-signout" onClick={lockDevice} title="Lock this device">
                <div className="profile-avatar"><LockKeyhole size={13} /></div>
                <div className="profile-name">Electrical Section<span>Lock this device</span></div>
              </button>
              : <div className="profile-chip"><div className="profile-avatar">ES</div><div className="profile-name">Electrical Section<span>Workspace</span></div></div>}
          </div>
        </header>
        <main className="page-content">
          <div className="workbook-strip">
            <div className="workbook-info"><FileSpreadsheet size={16} /><span>{sourceName}</span>{dirty && <span className="unsaved-tag">Not exported yet</span>}</div>
            <div className="workbook-actions">
              <button className="button button-muted button-small" disabled={!undoLabel} title={undoLabel ? `Undo: ${undoLabel}` : 'No changes to undo'} onClick={undoLastChange}><Undo2 size={15} /> Undo</button>
              <button className="button button-muted button-small" onClick={() => void exportTemplate()}><ArrowDownToLine size={15} /> Blank template</button>
              <input ref={inputRef} className="hidden-input" type="file" accept=".xlsx,.xls,.xlsm" multiple onChange={(event) => void importFiles(event.target.files)} />
              <button className="button button-muted button-small" disabled={working} onClick={() => inputRef.current?.click()}><ArrowUpFromLine size={15} /> {working ? 'Reading…' : 'Import Excel'}</button>
              <button className="button button-primary button-small" onClick={() => void exportFile()}><ArrowDownToLine size={15} /> Export Excel</button>
            </div>
          </div>
          {notice && <div className={`notice ${noticeError ? 'notice-error' : 'notice-success'}`} role={noticeError ? 'alert' : 'status'}>
            <span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice('')}><X size={15} /></button>
          </div>}
          {persistenceError && <div className="notice notice-error" role="alert">{persistenceError}</div>}
          {newerVersion && <div className="notice notice-info" role="status">
            <span>{builtInVersion
              ? `Newer data was published on ${publishedOn(newerVersion)}. This device still shows its own changes.`
              : 'This device shows its own older data, not the team data.'}</span>
            <button className="notice-retry" onClick={loadNewestData}>{builtInVersion ? 'Load the newer data' : 'Load the team data'}</button>
          </div>}
          {sourceName === 'No company workbook loaded' && <div className="notice notice-info" role="status">
            No company data is loaded. Import the approved Excel workbook; this app does not contain real equipment or inventory records.
          </div>}
          {/* A new key closes messages about the change that was just undone. */}
          <Outlet key={undoCount} />
          <footer className="page-footer"><span>© 2026 MCCI Electrical Section</span><span>Changes stay on this device until they are exported and published</span></footer>
        </main>
      </div>
    </div>
  )
}
