import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { emptyWorkbook } from '../data/sheets'
import { sheetNames, type WorkbookData } from '../types'
import { WorkspaceContext, type WorkspaceContextValue } from './workspaceContextValue'

const workspaceStorageKey = 'mcci-bearing-management-workspace-v1'
const emptySourceName = 'No company workbook loaded'

interface StoredWorkspace {
  data: WorkbookData
  sourceName: string
  dirty: boolean
}

function isStoredWorkspace(value: unknown): value is StoredWorkspace {
  if (!value || typeof value !== 'object') return false
  const workspace = value as Partial<StoredWorkspace>
  const data = workspace.data
  if (!data || typeof data !== 'object') return false
  return typeof workspace.sourceName === 'string'
    && typeof workspace.dirty === 'boolean'
    && sheetNames.every((name) => Array.isArray(data[name]))
}

function parseStoredWorkspace(serialized: string): StoredWorkspace {
  const parsed: unknown = JSON.parse(serialized)
  if (!isStoredWorkspace(parsed)) {
    throw new Error('Saved workspace has an invalid format.')
  }
  return parsed
}

function readStoredWorkspace(): StoredWorkspace & { persistenceError: string } {
  try {
    const serialized = window.localStorage.getItem(workspaceStorageKey)
    if (!serialized) {
      return { data: emptyWorkbook(), sourceName: emptySourceName, dirty: false, persistenceError: '' }
    }
    return { ...parseStoredWorkspace(serialized), persistenceError: '' }
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Browser storage is unavailable.'
    return {
      data: emptyWorkbook(),
      sourceName: emptySourceName,
      dirty: false,
      persistenceError: `Could not restore the saved local workspace: ${reason}`,
    }
  }
}

function saveStoredWorkspace(workspace: StoredWorkspace): string {
  try {
    window.localStorage.setItem(workspaceStorageKey, JSON.stringify(workspace))
    return ''
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Browser storage is unavailable.'
    return `Could not save this workspace in the browser: ${reason}. Export the workbook to keep a separate copy.`
  }
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [initialWorkspace] = useState(readStoredWorkspace)
  const [data, setData] = useState<WorkbookData>(initialWorkspace.data)
  const [dirty, setDirty] = useState(initialWorkspace.dirty)
  const [sourceName, setSourceName] = useState(initialWorkspace.sourceName)
  const [persistenceError, setPersistenceError] = useState(initialWorkspace.persistenceError)

  useEffect(() => {
    function restoreFromAnotherTab(event: StorageEvent) {
      if (event.key !== workspaceStorageKey) return
      if (event.newValue === null) {
        setData(emptyWorkbook())
        setSourceName(emptySourceName)
        setDirty(false)
        setPersistenceError('')
        return
      }
      try {
        const workspace = parseStoredWorkspace(event.newValue)
        setData(workspace.data)
        setSourceName(workspace.sourceName)
        setDirty(workspace.dirty)
        setPersistenceError('')
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'Saved workspace has an invalid format.'
        setPersistenceError(`Could not load a workspace update from another tab: ${reason}`)
      }
    }

    window.addEventListener('storage', restoreFromAnotherTab)
    return () => window.removeEventListener('storage', restoreFromAnotherTab)
  }, [])

  const value = useMemo<WorkspaceContextValue>(() => ({
    data,
    dirty,
    sourceName,
    persistenceError,
    setSheetRows: (sheetName, rows) => {
      const nextData = { ...data, [sheetName]: rows }
      setPersistenceError(saveStoredWorkspace({ data: nextData, sourceName, dirty: true }))
      setData(nextData)
      setDirty(true)
    },
    setSheetsRows: (updates) => {
      const nextData = { ...data }
      for (const [sheetName, rows] of Object.entries(updates)) {
        if (rows) nextData[sheetName] = rows
      }
      setPersistenceError(saveStoredWorkspace({ data: nextData, sourceName, dirty: true }))
      setData(nextData)
      setDirty(true)
    },
    replaceWorkbook: (nextData, name) => {
      setPersistenceError(saveStoredWorkspace({ data: nextData, sourceName: name, dirty: false }))
      setData(nextData)
      setSourceName(name)
      setDirty(false)
    },
    markExported: () => {
      setPersistenceError(saveStoredWorkspace({ data, sourceName, dirty: false }))
      setDirty(false)
    },
  }), [data, dirty, persistenceError, sourceName])

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
}
