export function normalizeEquipmentType(value: unknown): string {
  const type = String(value ?? '').trim()
  const normalized = type.toLowerCase().replace(/[\s_-]+/g, ' ').replace(/\s*\/\s*/g, '/')
  if (!normalized) return ''
  if (/^(beier|biere)(?:$|[\s/])/.test(normalized)) return 'Biere'
  if (/^cyclo(?:\/gear)?$/.test(normalized)) return 'Cyclo'
  if (/^(induction|induction motor)$/.test(normalized)) return 'Induction Motor'
  if (/^(gear|gearbox|reducer)$/.test(normalized)) return 'Gearbox'
  return type
}

export function isInductionMotor(value: unknown): boolean {
  return normalizeEquipmentType(value) === 'Induction Motor'
}

export function normalizeBearingPosition(value: unknown): string {
  const source = String(value ?? '').trim()
  const position = source.toLowerCase().replace(/[\s_-]+/g, '')
  if (['de', 'driveend'].includes(position)) return 'DE'
  if (['nde', 'nondriveend'].includes(position)) return 'NDE'
  if (position === 'loadside') return 'Load Side'
  if (position === 'fanside') return 'Fan Side'
  return source
}

/** Grade A (including 1A/2A) is SDM and B/C/D (including numbered variants) is Daily. Anything else needs review. */
export function overhaulClassFromMotorGrade(value: unknown): 'Daily' | 'SDM' | '' {
  const grade = String(value ?? '').trim().toUpperCase().replace(/^GRADE\s*/, '').replace(/\s/g, '')
  if (/^\d?A$/.test(grade)) return 'SDM'
  if (/^\d?[BCD]$/.test(grade)) return 'Daily'
  return ''
}
