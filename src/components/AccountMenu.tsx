import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, LockKeyhole, UserRound } from 'lucide-react'
import { useWorkspace } from '../context/useWorkspace'
import { accountName, accounts } from '../lib/accounts'

/** Shows whose ID is used for new records, and switches to someone else on a shared device. */
export function AccountMenu({ onLock }: { onLock?: () => void }) {
  const { account, chooseAccount } = useWorkspace()
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !menuRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  function choose(id: string) {
    setOpen(false)
    if (id !== account) chooseAccount(id)
  }

  return <div className="account-menu" ref={menuRef}>
    <button className="profile-chip profile-signout" aria-expanded={open} aria-label={`Account: ${accountName(account) || 'none'}. Switch account or lock`} onClick={() => setOpen(!open)}>
      <span className="profile-avatar">{account || <UserRound size={13} />}</span>
      <span className="profile-name">{accountName(account) || 'No account'}<span>Switch account or lock</span></span>
      <ChevronDown size={13} />
    </button>
    {open && <div className="account-popover">
      <strong>Who is using this device?</strong>
      {accounts.map((item) => <button key={item.id} onClick={() => choose(item.id)}>
        <span className="profile-avatar">{item.id}</span><span>{item.name}</span>{item.id === account && <Check size={14} aria-label="In use now" />}
      </button>)}
      <button onClick={() => choose('')}><span className="profile-avatar"><UserRound size={13} /></span><span>No account</span>{!account && <Check size={14} aria-label="In use now" />}</button>
      {onLock && <button className="account-lock" onClick={() => { setOpen(false); onLock() }}><span className="profile-avatar"><LockKeyhole size={13} /></span><span>Lock this device</span></button>}
    </div>}
  </div>
}
