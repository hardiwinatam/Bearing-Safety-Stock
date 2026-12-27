import { createContext } from 'react'
import type { LogEntry } from '../lib/changeLog'
import type { DataRow, WorkbookData } from '../types'

export interface WorkspaceContextValue {
  data: WorkbookData
  /** True when this device has changes that were not exported yet. */
  dirty: boolean
  /** True when this device has changes or an import on top of the built-in data. */
  edited: boolean
  sourceName: string
  persistenceError: string
  /** `loading` until the built-in data was checked, `locked` until the password was entered on this device. */
  access: 'loading' | 'locked' | 'open'
  accessError: string
  /** Publish time of the built-in data on this device, or an empty string when there is none. */
  builtInVersion: string
  /** Publish time of newer built-in data that was not loaded because this device has its own changes. */
  newerVersion: string
  /** Takes the team password with the person's ID, such as "password.bdw". */
  unlock: (typed: string) => Promise<void>
  /** ID of the account in use, or an empty string for someone without one, who types their initials. */
  account: string
  chooseAccount: (id: string) => void
  retry: () => void
  /** False when the published data could not be read, so there is nothing to unlock yet. */
  canUnlock: boolean
  /** Replaces this device's data with the newest built-in data. */
  loadNewest: () => Promise<void>
  /** Asks for the password again. Changes made on this device stay saved. */
  lock: () => void
  /** `label` says what changed, for the Undo button. */
  setSheetRows: (sheetName: string, rows: DataRow[], label: string) => void
  setSheetsRows: (updates: Partial<WorkbookData>, label: string) => void
  /** What Undo would turn back, or an empty string when there is nothing to undo. */
  undoLabel: string
  undo: () => void
  /** Every change on this device with its time, oldest first. */
  log: LogEntry[]
  replaceWorkbook: (data: WorkbookData, sourceName: string) => void
  markExported: () => void
}

export const WorkspaceContext = createContext<WorkspaceContextValue | null>(null)
