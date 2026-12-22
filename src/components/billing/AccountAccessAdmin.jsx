import { useState } from 'react'

export default function AccountAccessAdmin({ token }) {
  const [id, setId] = useState('')
  const [account, setAccount] = useState(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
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
      <button type="button" disabled={busy} onClick={() => {
        if (window.confirm((account.blocked ? 'Återaktivera ' : 'Spärra ') + (account.email || account.id) + '?')) void request(!account.blocked)
      }}>{account.blocked ? 'Återaktivera konto' : 'Spärra konto'}</button>
    </div>}
    {message && <p role="status">{message}</p>}
  </section>
}
