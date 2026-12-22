import { createContext } from 'react'
import type { DataRow, WorkbookData } from '../types'

export interface WorkspaceContextValue {
  data: WorkbookData
  dirty: boolean
  sourceName: string
  persistenceError: string
  setSheetRows: (sheetName: string, rows: DataRow[]) => void
  setSheetsRows: (updates: Partial<WorkbookData>) => void
  replaceWorkbook: (data: WorkbookData, sourceName: string) => void
  markExported: () => void
}

export const WorkspaceContext = createContext<WorkspaceContextValue | null>(null)
