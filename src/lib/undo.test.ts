import { describe, expect, it } from 'vitest'
import { applyUndoStep, createUndoStep, type UndoStep } from './undo'
import type { DataRow, WorkbookData } from '../types'

const row = (id: string, value = 1): DataRow => ({ ID: id, value })
const book = (A: DataRow[], B: DataRow[] = []): WorkbookData => ({ A, B }) as unknown as WorkbookData

describe('undo steps', () => {
  it('turns back added, edited, deleted and mixed changes in reverse order', () => {
    const states = [
      book([row('1'), row('2'), row('3')], [row('x')]),
      book([row('1'), row('2'), row('3'), row('4')], [row('x')]),
      book([row('1', 9), row('2'), row('3'), row('4', 7)], [row('x', 2)]),
      book([row('1', 9), row('3'), row('4', 7)], []),
      book([row('4', 7)], [row('y'), row('z')]),
    ]
    const steps = states.slice(1).map((state, index) => createUndoStep(states[index], state, `step ${index}`, index > 0))
    // Steps are saved as text on the device.
    const saved = JSON.parse(JSON.stringify(steps)) as UndoStep[]
    let data = states[4]
    for (let index = saved.length - 1; index >= 0; index -= 1) {
      data = applyUndoStep(data, saved[index])
      expect(data).toEqual(states[index])
    }
  })

  it('stores only the rows that changed', () => {
    const before = book(Array.from({ length: 500 }, (_, index) => row(String(index))))
    const after = book(before.A.map((item, index) => ({ ...item, value: index === 250 ? 5 : 1 })))
    expect(createUndoStep(before, after, 'one', false).sheets).toEqual({ A: { rows: [[250, row('250')]] } })
  })
})
