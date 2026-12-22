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
