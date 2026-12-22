import { describe, expect, it } from 'vitest'
import { isInductionMotor, normalizeBearingPosition, normalizeEquipmentType } from './equipment'

describe('equipment classification and bearing positions', () => {
  it('keeps Cyclo and Biere distinct from induction motors', () => {
    expect(normalizeEquipmentType('Induction')).toBe('Induction Motor')
    expect(normalizeEquipmentType('Cyclo / Gear')).toBe('Cyclo')
    expect(normalizeEquipmentType('Beier')).toBe('Biere')
    expect(normalizeEquipmentType('Biere gearbox + motor')).toBe('Biere')
    expect(isInductionMotor('Induction Motor')).toBe(true)
    expect(isInductionMotor('Cyclo')).toBe(false)
    expect(isInductionMotor('Biere')).toBe(false)
  })

  it('preserves Load Side and Fan Side as distinct bearing positions', () => {
    expect(normalizeBearingPosition('Load Side')).toBe('Load Side')
    expect(normalizeBearingPosition('Fan Side')).toBe('Fan Side')
    expect(normalizeBearingPosition('LoadSide')).toBe('Load Side')
    expect(normalizeBearingPosition('DE')).toBe('DE')
  })
})
