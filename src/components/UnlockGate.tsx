import { useState, type FormEvent } from 'react'
import { Activity, LockKeyhole } from 'lucide-react'
import { useWorkspace } from '../context/useWorkspace'

export function UnlockGate() {
  const { access, accessError, canUnlock, unlock, retry } = useWorkspace()
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    await unlock(password)
    setSubmitting(false)
  }

  if (access === 'loading') {
    return <main className="shared-access-page"><div className="shared-access-card"><Activity className="shared-access-icon" size={30} /><h1>Loading the bearing data…</h1></div></main>
  }

  if (!canUnlock) {
    return <main className="shared-access-page"><div className="shared-access-card"><Activity className="shared-access-icon" size={30} /><h1>The data could not be loaded</h1><div className="shared-access-error" role="alert">{accessError}</div><button className="button button-primary" type="button" onClick={retry}>Try again</button></div></main>
  }

  return (
    <main className="shared-access-page">
      <form className="shared-access-card" onSubmit={(event) => void handleSubmit(event)}>
        <div className="shared-access-brand"><Activity size={21} /><span>MCCI · BEARING MANAGEMENT</span></div>
        <h1>Enter the team password</h1>
        <p>Add a dot and your ID after the password, like <strong>password.id</strong>, so that your work is recorded under your name. This device asks again after 12 hours without use. Changes saved on this device are kept.</p>
        <label htmlFor="team-password">Password and ID</label>
        <input id="team-password" type="password" autoComplete="current-password" autoFocus required value={password} onChange={(event) => setPassword(event.target.value)} />
        {accessError && <div className="shared-access-error" role="alert">{accessError}</div>}
        <button className="button button-primary" disabled={submitting}>
          <LockKeyhole size={16} /> {submitting ? 'Opening…' : 'Open'}
        </button>
      </form>
    </main>
  )
}
