import { useRef, useState } from 'react'
import ConfirmDialog from '../a11y/ConfirmDialog.jsx'

export default function AccountAccessAdmin({ token }) {
  const [id, setId] = useState('')
  const [account, setAccount] = useState(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  // The app's own confirmation dialog instead of the browser's window.confirm.
  const [confirming, setConfirming] = useState(false)
  const toggleRef = useRef(null)
  async function request(blocked) {
    setBusy(true)
    setMessage('')
    const change = typeof blocked === 'boolean'
    if (!change) setAccount(null)
    try {
      const target = change ? account.id : id.trim()
      const response = await fetch(change ? '/api/billing/admin' : '/api/billing/admin?resource=account_access&target_user_id=' + encodeURIComponent(target), {
        method: change ? 'POST' : 'GET',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        ...(change ? { body: JSON.stringify({ action: 'set_account_access', target_user_id: target, blocked }) } : {}),
      })
      const data = await response.json()
      if (!response.ok || !data.ok || !data.account) throw new Error(data.error?.code === 'PROTECTED_ACCOUNT' ? 'Skyddat administratörskonto.' : 'Kontot kunde inte hanteras.')
      setAccount(data.account)
      if (change) setMessage(data.account.blocked ? 'Kontot är spärrat.' : 'Kontot är återaktiverat.')
    } catch (error) {
      setMessage(error.message || 'Kontot kunde inte hanteras.')
    } finally { setBusy(false) }
  }
  return <section className="app-information">
    <h3>Kontospärr</h3>
    <p>Spärrar skanningar och ny provperiod. Abonnemang och uppsägningsrätt påverkas inte.</p>
    <form onSubmit={event => { event.preventDefault(); if (!busy) void request() }}>
      <label className="field">Användar-ID
        <input value={id} onChange={event => { setId(event.target.value); setAccount(null); setMessage('') }} required disabled={busy}/>
      </label>
      <button type="submit" disabled={busy || !id.trim()}>Hämta konto</button>
    </form>
    {account && <div>
      <p>{account.email || account.id} – {account.blocked ? 'Spärrat' : 'Aktivt'}</p>
      <button ref={toggleRef} type="button" disabled={busy} onClick={() => setConfirming(true)}>{account.blocked ? 'Återaktivera konto' : 'Spärra konto'}</button>
    </div>}
    {account && confirming ? (
      <ConfirmDialog
        confirmLabel={account.blocked ? 'Återaktivera konto' : 'Spärra konto'}
        description={(account.blocked ? 'Återaktivera ' : 'Spärra ') + (account.email || account.id) + '?'}
        destructive={!account.blocked}
        fallbackFocusRef={toggleRef}
        title={account.blocked ? 'Återaktivera konto' : 'Spärra konto'}
        onCancel={() => setConfirming(false)}
        onConfirm={() => { setConfirming(false); void request(!account.blocked) }}
      />
    ) : null}
    {message && <p role="status">{message}</p>}
  </section>
}
