import { describe, expect, it } from 'vitest'
import { canOpenPage, splitSignIn } from './accounts'

it('leaves the overhaul forecast out for BDW only', () => {
  expect(['BDW', 'AZZ', ''].map((id) => canOpenPage(id, 'overhaul'))).toEqual([false, true, true])
  expect(canOpenPage('BDW', 'inventory')).toBe(true)
})

describe('sign-in', () => {
  it('reads the account after the last dot, whatever the capital letters', () => {
    expect(splitSignIn('secret.bdw')).toEqual({ passwords: ['secret'], account: 'BDW' })
    expect(splitSignIn('Secret.AZZ ')).toEqual({ passwords: ['Secret', 'secret'], account: 'AZZ' })
    expect(splitSignIn('se.cret.azz')).toEqual({ passwords: ['se.cret'], account: 'AZZ' })
  })

  it('treats everything else as the password alone', () => {
    expect(splitSignIn('secret')).toEqual({ passwords: ['secret'], account: '' })
    expect(splitSignIn('secret.xyz')).toEqual({ passwords: ['secret.xyz'], account: '' })
    expect(splitSignIn('.bdw')).toEqual({ passwords: ['.bdw'], account: '' })
  })
})
