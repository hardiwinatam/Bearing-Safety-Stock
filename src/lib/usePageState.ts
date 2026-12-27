import { useCallback, useState } from 'react'

const prefix = 'mcci-bearing-management-page:'

function read<Value extends string | boolean>(name: string, initial: Value): Value {
  try {
    const saved: unknown = JSON.parse(window.sessionStorage.getItem(prefix + name) ?? 'null')
    return typeof saved === typeof initial ? saved as Value : initial
  } catch {
    return initial
  }
}

/** Forgets every search and filter, for when the device is locked. */
export function forgetPageState() {
  try {
    Object.keys(window.sessionStorage)
      .filter((key) => key.startsWith(prefix))
      .forEach((key) => window.sessionStorage.removeItem(key))
  } catch {
    // Nothing was stored.
  }
}

/**
 * State such as a search or filter that is still there when someone opens another page and comes back.
 * Each browser tab has its own, and it ends when the tab is closed.
 */
export function usePageState(name: string, initial: boolean): [boolean, (value: boolean) => void]
export function usePageState<Value extends string = string>(name: string, initial: NoInfer<Value>): [Value, (value: Value) => void]
export function usePageState<Value extends string | boolean>(name: string, initial: Value): [Value, (value: Value) => void] {
  const [value, setValue] = useState<Value>(() => read<Value>(name, initial))
  const change = useCallback((next: Value) => {
    setValue(next)
    try {
      if (next === initial) window.sessionStorage.removeItem(prefix + name)
      else window.sessionStorage.setItem(prefix + name, JSON.stringify(next))
    } catch {
      // Without storage the search only lasts while the page is open.
    }
  }, [name, initial])
  return [value, change]
}
