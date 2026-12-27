import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { emptyWorkbook } from '../data/sheets'
import { sheetNames, type WorkbookData } from '../types'
import {
  deriveKey, fetchLockedData, openData, packWorkbook, unpackWorkbook, type LockedData, type PackedWorkbook,
} from '../lib/builtInData'
import { forgetPageState } from '../lib/usePageState'
import { appendLog, logStorageKey, readLog, stampNewRecords } from '../lib/changeLog'
import { accountStorageKey, readAccount, saveAccount, splitSignIn } from '../lib/accounts'
import { readInitials } from '../lib/workOrderId'
import { applyUndoStep, createUndoStep, undoLimit, type UndoStep } from '../lib/undo'
import { WorkspaceContext, type WorkspaceContextValue } from './workspaceContextValue'

const workspaceStorageKey = 'mcci-bearing-management-workspace-v1'
const keyStorageKey = 'mcci-bearing-management-key-v1'
const lastUsedStorageKey = 'mcci-bearing-management-last-used-v1'
/** A device that nobody has used for this long asks for the password again. */
const idleLimitMs = 12 * 60 * 60 * 1000
const idleCheckMs = 60 * 1000
const emptySourceName = 'No company workbook loaded'

interface Workspace {
  data: WorkbookData
  sourceName: string
  /** Changes that were not exported yet. */
  dirty: boolean
  /** Changes or an import since the built-in data was loaded. Exporting does not clear it. */
  edited: boolean
  builtInVersion: string
  /** The latest changes, oldest first. */
  undo: UndoStep[]
}

const emptyWorkspace = (): Workspace =>
  ({ data: emptyWorkbook(), sourceName: emptySourceName, dirty: false, edited: false, builtInVersion: '', undo: [] })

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
    undo: parsed.undo ?? [],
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

function readLastUsed(): number {
  try {
    return Number(window.localStorage.getItem(lastUsedStorageKey)) || 0
  } catch {
    return 0
  }
}

function saveLastUsed(): void {
  try {
    window.localStorage.setItem(lastUsedStorageKey, String(Date.now()))
  } catch {
    // Without storage the password is asked again next time.
  }
}

const isIdle = (lastUsed: number): boolean => Date.now() - lastUsed >= idleLimitMs

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [initial] = useState(readWorkspace)
  const [workspace, setWorkspace] = useState<Workspace>(initial.workspace ?? emptyWorkspace)
  const [persistenceError, setPersistenceError] = useState(initial.error)
  const [access, setAccess] = useState<WorkspaceContextValue['access']>('loading')
  const [accessError, setAccessError] = useState('')
  const [newerVersion, setNewerVersion] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [lockedData, setLockedData] = useState<LockedData | null>(null)
  const [log, setLog] = useState(readLog)
  const [account, setAccount] = useState(() => readAccount() ?? '')
  const lockedRef = useRef<LockedData | null>(null)

  const store = useCallback((next: Workspace) => {
    setPersistenceError(saveWorkspace(next))
    setWorkspace(next)
  }, [])

  const chooseAccount = useCallback((id: string) => {
    saveAccount(id)
    setAccount(id)
  }, [])

  const record = useCallback((text: string) => {
    setLog(appendLog({ time: new Date().toISOString(), text, by: account || readInitials() }))
  }, [account])

  /**
   * Opens this device when the key fits the published data. A device with changes of its own keeps them
   * unless `replace` is set.
   */
  const open = useCallback(async (locked: LockedData, key: string, { replace = false, person }: { replace?: boolean; person?: string } = {}): Promise<boolean> => {
    const opened = await openData(locked, key)
    if (!opened) return false
    const saved = replace ? null : readWorkspace().workspace
    // Before the key, because other tabs open as soon as that is there.
    if (person !== undefined) chooseAccount(person)
    saveKey(key)
    saveLastUsed()
    if (saved && (saved.edited || saved.builtInVersion === locked.version)) {
      setWorkspace(saved)
      setNewerVersion(saved.builtInVersion === locked.version ? '' : locked.version)
    } else {
      store({ data: opened.data, sourceName: opened.name, dirty: false, edited: false, builtInVersion: locked.version, undo: [] })
      setNewerVersion('')
    }
    setAccessError('')
    setAccess('open')
    return true
  }, [store, chooseAccount])

  /** Asks for the password again. Changes made on this device stay saved; the published data is removed. */
  const lock = useCallback(() => {
    saveKey('')
    forgetPageState()
    chooseAccount('')
    saveAccount(null)
    if (!workspace.edited) {
      try {
        window.localStorage.removeItem(workspaceStorageKey)
      } catch (error) {
        setPersistenceError(`Could not remove the data from this device: ${reasonOf(error)}`)
      }
      setWorkspace(emptyWorkspace())
    }
    setNewerVersion('')
    setAccess('locked')
  }, [workspace.edited, chooseAccount])

  useEffect(() => {
    let active = true
    async function start() {
      // A device that was opened before there were accounts signs in once more.
      const key = isIdle(readLastUsed()) || readAccount() === null ? '' : readKey()
      try {
        const locked = await fetchLockedData()
        if (!active) return
        lockedRef.current = locked
        setLockedData(locked)
        if (!locked) {
          setAccess('open')
          return
        }
        if (!key || !await open(locked, key)) {
          saveKey('')
          if (active) setAccess('locked')
        }
      } catch (error) {
        if (!active) return
        if (key && readWorkspace().workspace) {
          setAccess('open')
          return
        }
        setAccessError(`The data could not be loaded. Check the internet connection and try again. (${reasonOf(error)})`)
        setAccess('locked')
      }
    }
    void start()
    return () => { active = false }
  }, [attempt, open])

  const guarded = access === 'open' && Boolean(readKey())
  useEffect(() => {
    if (!guarded) return
    let lastUsed = Date.now()
    const check = (): boolean => {
      // Another tab may have been used in the meantime.
      if (!isIdle(Math.max(lastUsed, readLastUsed()))) return false
      lock()
      return true
    }
    const use = () => {
      if (check() || Date.now() - lastUsed < idleCheckMs) return
      lastUsed = Date.now()
      saveLastUsed()
    }
    const timer = window.setInterval(check, idleCheckMs)
    const events = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const
    for (const name of events) window.addEventListener(name, use, { passive: true, capture: true })
    document.addEventListener('visibilitychange', check)
    window.addEventListener('pageshow', check)
    return () => {
      window.clearInterval(timer)
      for (const name of events) window.removeEventListener(name, use, { capture: true })
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('pageshow', check)
    }
  }, [guarded, lock])

  useEffect(() => {
    function followOtherTab(event: StorageEvent) {
      if (event.key === keyStorageKey && lockedRef.current) {
        // Locked or opened in another tab.
        if (event.newValue) setAttempt((current) => current + 1)
        else setAccess('locked')
        return
      }
      if (event.key === accountStorageKey) setAccount(readAccount() ?? '')
      if (event.key === logStorageKey) setLog(readLog())
      if (event.key !== workspaceStorageKey) return
      if (event.newValue === null) {
        setWorkspace(emptyWorkspace())
        setPersistenceError('')
        return
      }
      try {
        const next = parseWorkspace(event.newValue)
        setWorkspace(next)
        setPersistenceError('')
        if (next.builtInVersion === lockedRef.current?.version) setNewerVersion('')
      } catch (error) {
        setPersistenceError(`Could not load a workspace update from another tab: ${reasonOf(error)}`)
      }
    }
    window.addEventListener('storage', followOtherTab)
    return () => window.removeEventListener('storage', followOtherTab)
  }, [])

  const change = useCallback((updates: Partial<WorkbookData>, label: string) => {
    const data = { ...workspace.data }
    for (const [sheetName, rows] of Object.entries(stampNewRecords(workspace.data, updates, account || readInitials()))) {
      if (rows) data[sheetName] = rows
    }
    const undo = [...workspace.undo, createUndoStep(workspace.data, data, label, workspace.edited)].slice(-undoLimit)
    store({ ...workspace, data, dirty: true, edited: true, undo })
    record(label)
  }, [workspace, store, record, account])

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
    account,
    chooseAccount,
    unlock: async (typed) => {
      const locked = lockedData
      if (!locked) return
      setAccessError('')
      try {
        const { passwords, account: person } = splitSignIn(typed)
        for (const password of passwords) {
          const key = await deriveKey(password, locked.salt, locked.iterations)
          if (await open(locked, key, { person })) return
        }
        setAccessError('That password or ID is not correct. Type the team password, a dot and your ID.')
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
      if (!key || !await open(locked, key, { replace: true })) setAccess('locked')
      else record('Team data loaded; the changes on this device were replaced')
    },
    lock,
    setSheetRows: (sheetName, rows, label) => change({ [sheetName]: rows }, label),
    setSheetsRows: change,
    undoLabel: workspace.undo.at(-1)?.label ?? '',
    undo: () => {
      const step = workspace.undo.at(-1)
      if (!step) return
      // Without other changes the device has the published data again, so there is nothing to export.
      store({
        ...workspace,
        data: applyUndoStep(workspace.data, step),
        dirty: step.edited,
        edited: step.edited,
        undo: workspace.undo.slice(0, -1),
      })
      record(`Undone: ${step.label}`)
    },
    replaceWorkbook: (data, sourceName) => {
      store({ ...workspace, data, sourceName, dirty: false, edited: true, undo: [] })
      record(`Excel imported: ${sourceName}`)
    },
    markExported: () => {
      store({ ...workspace, dirty: false })
      record('Excel exported')
    },
    log,
  }), [workspace, persistenceError, access, accessError, lockedData, newerVersion, open, lock, store, change, record, log, account, chooseAccount])

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
}
