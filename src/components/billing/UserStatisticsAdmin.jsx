import { useEffect, useState } from 'react'
import { conversionRate } from './userStatisticsFormat.js'
import './UserStatisticsAdmin.css'

function countryName(code) {
  if (!code || code === 'UNKNOWN') return 'Okänt land'
  try {
    return new Intl.DisplayNames(['sv'], { type: 'region' }).of(code) || code
  } catch {
    return code
  }
}

function count(value) {
  return Number(value) || 0
}

function updatedAt(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', dateStyle: 'short', timeStyle: 'short' }).format(date)
}

function Tile({ label, value, all, hint }) {
  const internal = all != null && count(all) !== count(value)
  return (
    <div className="user-stats__tile">
      <small>{label}</small>
      <strong>{value}</strong>
      {internal ? <span>inkl. test/admin: {all}</span> : hint ? <span>{hint}</span> : null}
    </div>
  )
}

/**
 * User Statistics (billing_admin): registrations, confirmations, trials,
 * paying customers, scans, countries and trial conversion from Production.
 * Large numbers are real customers; test and admin accounts are shown apart.
 */
export default function UserStatisticsAdmin({ token, fetcher = fetch }) {
  const [state, setState] = useState({ status: 'loading', statistics: null })
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (!token) return undefined
    let cancelled = false
    fetcher('/api/billing/user-statistics', { headers: { Authorization: `Bearer ${token}` } })
      .then(async (response) => {
        const payload = await response.json().catch(() => null)
        if (cancelled) return
        if (!response.ok || payload?.ok !== true || !payload.statistics) setState({ status: 'unavailable', statistics: null })
        else setState({ status: 'ready', statistics: payload.statistics })
      })
      .catch(() => { if (!cancelled) setState({ status: 'unavailable', statistics: null }) })
    return () => { cancelled = true }
  }, [fetcher, reloadKey, token])

  const reload = () => {
    setState((current) => ({ status: 'loading', statistics: current.statistics }))
    setReloadKey((key) => key + 1)
  }

  if (!token) return null
  const stats = state.statistics
  const users = stats?.users || {}
  const conversion = stats?.conversion || {}
  const countries = Array.isArray(stats?.countries) ? stats.countries : []

  return (
    <section className="user-stats" aria-labelledby="user-stats-title">
      <div className="user-stats__head">
        <h3 id="user-stats-title">User Statistics</h3>
        <button type="button" onClick={reload} disabled={state.status === 'loading'}>
          {state.status === 'loading' ? 'Hämtar…' : 'Uppdatera'}
        </button>
      </div>
      {state.status === 'unavailable' ? <p role="status">Statistiken kunde inte hämtas just nu.</p> : null}
      {state.status === 'loading' && !stats ? <p role="status">Hämtar statistik…</p> : null}
      {stats ? (
        <>
          <div className="user-stats__grid" role="group" aria-label="Användarstatistik">
            <Tile label="Registrerade användare" value={count(users.total?.customers)} all={users.total?.all} />
            <Tile label="Nya i dag" value={count(users.new_today?.customers)} all={users.new_today?.all} />
            <Tile label="Bekräftade konton" value={count(users.confirmed?.customers)} all={users.confirmed?.all} />
            <Tile label="Obekräftade konton" value={count(users.unconfirmed?.customers)} all={users.unconfirmed?.all} />
            <Tile label="Aktiva gratisperioder" value={count(stats.trials?.active?.customers)} all={stats.trials?.active?.all} />
            <Tile label="Avslutade gratisperioder" value={count(stats.trials?.ended?.customers)} all={stats.trials?.ended?.all} />
            <Tile label="Aktiva betalande kunder" value={count(stats.paying_active?.customers)} all={stats.paying_active?.all} />
            <Tile label="Gratisskanningar" value={count(stats.scans?.free?.customers)} all={stats.scans?.free?.all} />
            <Tile label="Betalskanningar" value={count(stats.scans?.paid?.customers)} all={stats.scans?.paid?.all} />
            <Tile
              label="Gratis → betalande"
              value={conversionRate(conversion.converted_customers, conversion.trial_customers)}
              hint={`${count(conversion.converted_customers)} av ${count(conversion.trial_customers)} med gratisperiod`}
            />
          </div>

          <div className="user-stats__countries">
            <h4>Användare per land</h4>
            {countries.length === 0 ? <p>Inga användare ännu.</p> : (
              <table>
                <thead><tr><th scope="col">Land</th><th scope="col">Kunder</th><th scope="col">Alla konton</th></tr></thead>
                <tbody>
                  {countries.map((row) => (
                    <tr key={row.country}>
                      <td>{countryName(row.country)}</td>
                      <td>{count(row.customers)}</td>
                      <td>{count(row.all)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <p className="user-stats__note">
            Stora siffror gäller riktiga kunder. Ägare och administratörer ({count(users.internal?.admin)}) och testkonton
            ({count(users.internal?.test)}) räknas separat. Skanningar klassas efter planen i skanningens kvotreservation,
            annars efter kontots tilldelade plan när skanningen gjordes. Gratisskanningar omfattar gratisplan och gratisperiod
            ({count(stats.scans?.trial?.customers)} under gratisperiod).
            {count(stats.scans?.unclassified?.all) > 0
              ? ` ${count(stats.scans?.unclassified?.all)} skanningar (${count(stats.scans?.unclassified?.customers)} från kunder) saknar kvot- och plandata och räknas varken som gratis eller betalda.`
              : ''}
            {' '}Uppdaterad {updatedAt(stats.generated_at)}.
          </p>
        </>
      ) : null}
    </section>
  )
}
