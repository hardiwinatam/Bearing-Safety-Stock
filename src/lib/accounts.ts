export interface Account {
  /** Used in work order numbers and in every record of who did something. Two to four capital letters. */
  id: string
  name: string
  /** Paths of pages that this person does not get. */
  hiddenPages?: string[]
}

/** People with an account. Add a line here for a new colleague. */
export const accounts: Account[] = [
  { id: 'BDW', name: 'Baidowi', hiddenPages: ['overhaul'] },
  { id: 'AZZ', name: 'M. Lutfi Aziz' },
]

export const accountStorageKey = 'mcci-bearing-management-account-v1'

/** The name that belongs to an ID, or an empty string for someone who is not on the list. */
export function accountName(id: string): string {
  return accounts.find((account) => account.id === id)?.name ?? ''
}

/** False for a page that the account does not get. Someone without an account gets every page. */
export function canOpenPage(id: string, path: string): boolean {
  return !accounts.find((account) => account.id === id)?.hiddenPages?.includes(path)
}

/**
 * Someone signs in with the team password, a dot and their ID, such as "password.bdw". Without an ID the
 * account is empty, and that person types their initials in the app. Capital letters do not matter, so the
 * password is also tried in small letters.
 */
export function splitSignIn(typed: string): { passwords: string[]; account: string } {
  const dot = typed.lastIndexOf('.')
  const id = typed.slice(dot + 1).trim().toUpperCase()
  const account = dot > 0 && accountName(id) ? id : ''
  const password = account ? typed.slice(0, dot) : typed
  return { passwords: [...new Set([password, password.toLowerCase()])], account }
}

/** The account on this device: empty for someone without one, and null when nobody signed in yet. */
export function readAccount(): string | null {
  try {
    const saved = window.localStorage.getItem(accountStorageKey)
    return saved === null || accountName(saved) ? saved : ''
  } catch {
    return null
  }
}

export function saveAccount(id: string | null): void {
  try {
    if (id === null) window.localStorage.removeItem(accountStorageKey)
    else window.localStorage.setItem(accountStorageKey, id)
  } catch {
    // Without storage the password is asked again next time, and the account with it.
  }
}
