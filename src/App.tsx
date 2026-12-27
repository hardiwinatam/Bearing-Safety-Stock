import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { WorkspaceProvider } from './context/WorkspaceContext'
import { useWorkspace } from './context/useWorkspace'
import { UnlockGate } from './components/UnlockGate'
import { sheetDefinitions } from './data/sheets'
import { canOpenPage } from './lib/accounts'

const Dashboard = lazy(() => import('./components/Dashboard').then((module) => ({ default: module.Dashboard })))
const ModulePage = lazy(() => import('./components/ModulePage').then((module) => ({ default: module.ModulePage })))
const ClockHistory = lazy(() => import('./components/ClockHistory').then((module) => ({ default: module.ClockHistory })))
const PurchaseList = lazy(() => import('./components/PurchaseList').then((module) => ({ default: module.PurchaseList })))
const BearingSpecificationPage = lazy(() => import('./components/BearingSpecificationPage').then((module) => ({ default: module.BearingSpecificationPage })))

function WorkspaceApp() {
  const { access, account } = useWorkspace()

  if (access !== 'open') {
    return <UnlockGate />
  }

  return (
    <Suspense fallback={<div className="loading-state">Loading workspace…</div>}>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<Dashboard />} />
          {sheetDefinitions.filter((sheet) => canOpenPage(account, sheet.path)).map((sheet) => (
            <Route
              key={sheet.name}
              path={sheet.path}
              element={<ModulePage key={sheet.name} definition={sheet} />}
            />
          ))}
          <Route path="bearing-specification" element={<BearingSpecificationPage />} />
          <Route path="purchase-list" element={<PurchaseList />} />
          <Route path="clock-history" element={<ClockHistory />} />
          <Route path="components" element={<Navigate to="/equipment" replace />} />
          <Route path="bearings" element={<Navigate to="/bearing-specification" replace />} />
          <Route path="mappings" element={<Navigate to="/bearing-specification" replace />} />
          <Route path="reports" element={<ModulePage key="reports" definition={sheetDefinitions[0]} reports />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  )
}

function App() {
  return (
    <WorkspaceProvider>
      <WorkspaceApp />
    </WorkspaceProvider>
  )
}

export default App
