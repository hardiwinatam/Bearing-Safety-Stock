import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { emptyWorkbook } from '../data/sheets'
import { sheetNames, type WorkbookData } from '../types'
import {
  deriveKey, fetchLockedData, openData, packWorkbook, unpackWorkbook, type LockedData, type PackedWorkbook,
} from '../lib/builtInData'
import { WorkspaceContext, type WorkspaceContextValue } from './workspaceContextValue'

const workspaceStorageKey = 'mcci-bearing-management-workspace-v1'
const keyStorageKey = 'mcci-bearing-management-key-v1'
const emptySourceName = 'No company workbook loaded'

interface Workspace {
  data: WorkbookData
  sourceName: string
  /** Changes that were not exported yet. */
  dirty: boolean
  /** Changes or an import since the built-in data was loaded. Exporting does not clear it. */
  edited: boolean
  builtInVersion: string
}

const emptyWorkspace = (): Workspace =>
  ({ data: emptyWorkbook(), sourceName: emptySourceName, dirty: false, edited: false, builtInVersion: '' })

function parseWorkspace(serialized: string): Workspace {
  const parsed = JSON.parse(serialized) as Partial<Workspace> & { sheets?: PackedWorkbook }
  // Earlier versions stored the rows as `data`.
  const data = parsed?.sheets ? unpackWorkbook(parsed.sheets) : parsed?.data
  if (!data || typeof parsed.sourceName !== 'string' || !sheetNames.every((name) => Array.isArray(data[name]))) {
    throw new Error('Saved workspace has an invalid format.')
  }
  const hasRows = Object.values(data).some((rows) => rows.length > 0)
  return {
    data,
    sourceName: parsed.sourceName,
    dirty: Boolean(parsed.dirty),
    edited: parsed.edited ?? hasRows,
    builtInVersion: parsed.builtInVersion ?? '',
  }
}

const reasonOf = (error: unknown): string => error instanceof Error ? error.message : 'Browser storage is unavailable.'

function readWorkspace(): { workspace: Workspace | null; error: string } {
  try {
    const serialized = window.localStorage.getItem(workspaceStorageKey)
    return { workspace: serialized ? parseWorkspace(serialized) : null, error: '' }
  } catch (error) {
    return { workspace: null, error: `Could not restore the data saved on this device: ${reasonOf(error)}` }
  }
}

function saveWorkspace({ data, ...rest }: Workspace): string {
  try {
    window.localStorage.setItem(workspaceStorageKey, JSON.stringify({ ...rest, sheets: packWorkbook(data) }))
    return ''
  } catch (error) {
    return `Could not save this workspace in the browser: ${reasonOf(error)}. Export the workbook to keep a separate copy.`
  }
}

function readKey(): string {
  try {
    return window.localStorage.getItem(keyStorageKey) ?? ''
  } catch {
    return ''
  }
}

function saveKey(key: string): void {
  try {
    if (key) window.localStorage.setItem(keyStorageKey, key)
    else window.localStorage.removeItem(keyStorageKey)
  } catch {
    // Without storage the password is asked again next time.
  }
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [initial] = useState(readWorkspace)
  const [workspace, setWorkspace] = useState<Workspace>(initial.workspace ?? emptyWorkspace)
  const [persistenceError, setPersistenceError] = useState(initial.error)
  const [access, setAccess] = useState<WorkspaceContextValue['access']>('loading')
  const [accessError, setAccessError] = useState('')
  const [newerVersion, setNewerVersion] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [lockedData, setLockedData] = useState<LockedData | null>(null)
  const lockedRef = useRef<LockedData | null>(null)

  const store = useCallback((next: Workspace) => {
    setPersistenceError(saveWorkspace(next))
    setWorkspace(next)
  }, [])

  /** Opens the published data with a key and makes it this device's data. */
  const openBuiltIn = useCallback(async (locked: LockedData, key: string): Promise<boolean> => {
    const opened = await openData(locked, key)
    if (!opened) return false
    saveKey(key)
    store({ data: opened.data, sourceName: opened.name, dirty: false, edited: false, builtInVersion: locked.version })
    setNewerVersion('')
    setAccessError('')
    setAccess('open')
    return true
  }, [store])

  useEffect(() => {
    let active = true
    async function start() {
      const { workspace: saved } = readWorkspace()
      try {
        const locked = await fetchLockedData()
        if (!active) return
        lockedRef.current = locked
        setLockedData(locked)
        if (!locked || saved?.builtInVersion === locked.version) {
          setAccess('open')
          return
        }
        if (saved?.edited) {
          // This device has its own work. Keep it, and let the person choose when to load the new data.
          setNewerVersion(locked.version)
          setAccess('open')
          return
        }
        const key = readKey()
        if (!key || !await openBuiltIn(locked, key)) {
          if (active) setAccess('locked')
        }
      } catch (error) {
        if (!active) return
        if (saved?.builtInVersion || saved?.edited) {
          setAccess('open')
          return
        }
        setAccessError(`The data could not be loaded. Check the internet connection and try again. (${reasonOf(error)})`)
        setAccess('locked')
      }
    }
    void start()
    return () => { active = false }
  }, [attempt, openBuiltIn])

  useEffect(() => {
    function followOtherTab(event: StorageEvent) {
      if (event.key !== workspaceStorageKey) return
      if (event.newValue === null) {
        // Locked or cleared in another tab.
        setWorkspace(emptyWorkspace())
        setPersistenceError('')
        if (lockedRef.current) setAccess('locked')
        return
      }
      try {
        const next = parseWorkspace(event.newValue)
        setWorkspace(next)
        setPersistenceError('')
        if (next.builtInVersion && next.builtInVersion === lockedRef.current?.version) {
          setNewerVersion('')
          setAccess('open')
        }
      } catch (error) {
        setPersistenceError(`Could not load a workspace update from another tab: ${reasonOf(error)}`)
      }
    }
    window.addEventListener('storage', followOtherTab)
    return () => window.removeEventListener('storage', followOtherTab)
  }, [])

  const value = useMemo<WorkspaceContextValue>(() => ({
    data: workspace.data,
    dirty: workspace.dirty,
    edited: workspace.edited,
    sourceName: workspace.sourceName,
    persistenceError,
    access,
    accessError,
    canUnlock: lockedData !== null,
    builtInVersion: workspace.builtInVersion,
    newerVersion,
    unlock: async (password) => {
      const locked = lockedData
      if (!locked) return
      setAccessError('')
      try {
        const key = await deriveKey(password, locked.salt, locked.iterations)
        if (!await openBuiltIn(locked, key)) setAccessError('That password is not correct.')
      } catch (error) {
        setAccessError(`The data could not be opened: ${reasonOf(error)}`)
      }
    },
    retry: () => {
      setAccessError('')
      setAccess('loading')
      setAttempt((current) => current + 1)
    },
    loadNewest: async () => {
      const locked = lockedData
      if (!locked) return
      const key = readKey()
      // This device's data stays saved until the password screen opens the new data.
      if (!key || !await openBuiltIn(locked, key)) setAccess('locked')
    },
    lock: () => {
      saveKey('')
      try {
        window.localStorage.removeItem(workspaceStorageKey)
      } catch (error) {
        setPersistenceError(`Could not remove the data from this device: ${reasonOf(error)}`)
        return
      }
      setWorkspace(emptyWorkspace())
      setNewerVersion('')
      setAccess('locked')
    },
    setSheetRows: (sheetName, rows) =>
      store({ ...workspace, data: { ...workspace.data, [sheetName]: rows }, dirty: true, edited: true }),
    setSheetsRows: (updates) => {
      const data = { ...workspace.data }
      for (const [sheetName, rows] of Object.entries(updates)) {
        if (rows) data[sheetName] = rows
      }
      store({ ...workspace, data, dirty: true, edited: true })
    },
    replaceWorkbook: (data, sourceName) => store({ ...workspace, data, sourceName, dirty: false, edited: true }),
    markExported: () => store({ ...workspace, dirty: false }),
  }), [workspace, persistenceError, access, accessError, lockedData, newerVersion, openBuiltIn, store])

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
}
