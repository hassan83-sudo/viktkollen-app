import { useEffect, useState } from 'react'
import { fetchBillingOverview, formatKronor, formatSwedishDate } from '../../services/billing/billingOverviewClient.js'

const KIND_LABELS = Object.freeze({
  purchase: 'Köp',
  renewal: 'Förnyelse',
  upgrade: 'Uppgradering',
})

/** #236: nästa debitering, betalningshistorik och extra skanningar. */
export default function BillingOverview({ authLoading = false, isAuthenticated = false, overview: provided, reloadKey = 0 }) {
  const [fetched, setState] = useState({ overview: null, status: 'loading' })
  // Abonnemangssidan hämtar översikten en gång och skickar den hit.
  const state = provided !== undefined
    ? { overview: provided, status: provided ? 'ready' : provided === null ? 'unavailable' : 'loading' }
    : fetched

  useEffect(() => {
    if (provided !== undefined || authLoading || !isAuthenticated) return undefined
    let cancelled = false
    fetchBillingOverview()
      .then((overview) => {
        if (!cancelled) setState({ overview, status: overview ? 'ready' : 'unavailable' })
      })
      .catch(() => {
        if (!cancelled) setState({ overview: null, status: 'unavailable' })
      })
    return () => {
      cancelled = true
    }
  }, [authLoading, isAuthenticated, provided, reloadKey])

  if (authLoading || !isAuthenticated) return null
  const overview = state.overview
  const history = Array.isArray(overview?.history) ? overview.history : []
  const next = overview?.nextCharge
  const carryover = Number.isInteger(overview?.carryover) ? overview.carryover : 0
  const extraScans = Number.isInteger(overview?.extraScans) ? overview.extraScans : 0

  return (
    <section className="app-information billing-overview" aria-labelledby="billing-overview-title">
      <h3 id="billing-overview-title">Betalningar</h3>
      {state.status === 'loading' ? <p role="status">Hämtar betalningar…</p> : null}
      {state.status === 'unavailable' ? <p role="status">Betalningarna kunde inte hämtas just nu.</p> : null}
      {state.status === 'ready' ? (
        <>
          <h4>Nästa debitering</h4>
          {next ? (
            <p>
              {formatKronor(next.amountMinor)} den {formatSwedishDate(next.at)}
              {next.planChange ? ` (byte till ${next.priceText} från nästa period)` : ''}
            </p>
          ) : (
            <p>Ingen kommande debitering.</p>
          )}
          <h4>Extra skanningar</h4>
          <p>
            {extraScans > 0 ? `${extraScans} separat köpta skanningar, behålls.` : 'Inga separat köpta skanningar.'}
            {carryover > 0 ? ` ${carryover} överförda skanningar ingår i den här perioden.` : ''}
          </p>
          <h4>Betalningshistorik</h4>
          {overview.historyAvailable === false ? (
            <p role="status">Betalningshistoriken kunde inte hämtas just nu.</p>
          ) : history.length ? (
            <ul className="billing-overview-history">
              {history.map((row, index) => (
                <li key={`${row.at}-${index}`}>
                  <span>{formatSwedishDate(row.at)}</span>{' '}
                  <span>{KIND_LABELS[row.kind] || 'Betalning'} {row.priceText}</span>{' '}
                  <span>{formatKronor(row.amountMinor)}</span>
                  {row.kind === 'upgrade' && Number.isInteger(row.carryover) && row.carryover > 0
                    ? <span>{` – ${row.carryover} skanningar överfördes`}</span>
                    : null}
                </li>
              ))}
            </ul>
          ) : (
            <p>Inga betalningar ännu.</p>
          )}
        </>
      ) : null}
    </section>
  )
}
