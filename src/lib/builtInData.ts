import type { CellValue, DataRow, WorkbookData } from '../types'

/** Rows stored as arrays under one list of columns. Much smaller than repeating every column name per row. */
export interface PackedSheet {
  columns: string[]
  rows: CellValue[][]
}
export type PackedWorkbook = Record<string, PackedSheet>

/** The data file that is published with the site. Everything readable without the password is listed here. */
export interface LockedData {
  format: 1
  /** Publish time in ISO format. It also tells a device whether it already has this data. */
  version: string
  iterations: number
  salt: string
  iv: string
  content: string
}

export interface BuiltInData {
  name: string
  data: WorkbookData
}

export const keyIterations = 600000

export function packWorkbook(data: WorkbookData): PackedWorkbook {
  return Object.fromEntries(Object.entries(data).map(([name, rows]) => {
    const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))]
    return [name, { columns, rows: rows.map((row) => columns.map((column) => row[column] ?? '')) }]
  }))
}

export function unpackWorkbook(packed: PackedWorkbook): WorkbookData {
  return Object.fromEntries(Object.entries(packed).map(([name, sheet]) => [
    name,
    sheet.rows.map((row): DataRow => Object.fromEntries(sheet.columns.map((column, index) => [column, row[index] ?? '']))),
  ]))
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000))
  }
  return btoa(binary)
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0))
}

async function transform(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer())
}

function importKey(key: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', fromBase64(key), 'AES-GCM', false, ['encrypt', 'decrypt'])
}

/** Turns the password into the key that locks the data. Slow on purpose, so passwords cannot be guessed quickly. */
export async function deriveKey(password: string, salt: string, iterations: number): Promise<string> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC').trim()), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64(salt), iterations }, material, 256)
  return toBase64(new Uint8Array(bits))
}

/**
 * Locks a workspace with a password. Pass the salt of the previous file to keep the same key, so devices that
 * are already unlocked pick up the new data by themselves. Leave it out when the password changes.
 */
export async function lockData(source: BuiltInData, password: string, version: string, previousSalt?: string): Promise<LockedData> {
  const salt = previousSalt ?? toBase64(crypto.getRandomValues(new Uint8Array(16)))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const plain = new TextEncoder().encode(JSON.stringify({ name: source.name, sheets: packWorkbook(source.data) }))
  const key = await importKey(await deriveKey(password, salt, keyIterations))
  const content = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(version) }, key, await transform(plain, new CompressionStream('gzip')))
  return { format: 1, version, iterations: keyIterations, salt, iv: toBase64(iv), content: toBase64(new Uint8Array(content)) }
}

/** Opens the data, or returns null when the key is wrong. */
export async function openData(locked: LockedData, key: string): Promise<BuiltInData | null> {
  let plain: ArrayBuffer
  try {
    plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(locked.iv), additionalData: new TextEncoder().encode(locked.version) },
      await importKey(key),
      fromBase64(locked.content),
    )
  } catch {
    return null
  }
  const text = new TextDecoder().decode(await transform(new Uint8Array(plain), new DecompressionStream('gzip')))
  const parsed = JSON.parse(text) as { name: string; sheets: PackedWorkbook }
  return { name: parsed.name, data: unpackWorkbook(parsed.sheets) }
}

/** Reads the published data file. Returns null when the site was built without one. */
export async function fetchLockedData(): Promise<LockedData | null> {
  const response = await fetch(`${import.meta.env.BASE_URL}built-in-data.json`, { cache: 'no-cache' })
  if (response.status === 404 || response.headers.get('content-type')?.includes('text/html')) return null
  if (!response.ok) throw new Error(`The data file could not be loaded (${response.status}).`)
  const value = await response.json() as LockedData
  if (value.format !== 1) throw new Error('The data file has an unknown format. Reload the page to get the newest version of the app.')
  return value
}
