import { useEffect, useState } from 'react'
import { formatSek, REGION_LABELS, totalsByRegion } from './salesSummaryFormat.js'

const PERIOD_LABELS = Object.freeze({ month: 'Månad', quarter: 'Kvartal', year: 'År' })

function countryName(code) {
  try {
    return new Intl.DisplayNames(['sv'], { type: 'region' }).of(code) || code
  } catch {
    return code
  }
}

/**
 * #intl-payments: försäljning, moms och antal betalningar per land, region
 * och period. Läser bara via servern (billing_admin). Visar EU-tröskeln
 * 99 680 kr och bevakade registreringsgränser utanför EU.
 */
export default function SalesSummaryAdmin({ token, fetcher = fetch }) {
  const [year, setYear] = useState(() => new Date().getFullYear())
  const [period, setPeriod] = useState('month')
  const [state, setState] = useState({ status: 'loading', summary: null })

  useEffect(() => {
    if (!token) return undefined
    let cancelled = false
    const query = new URLSearchParams({ from: `${year}-01-01`, period, to: `${year}-12-31` })
    fetcher(`/api/billing/sales-summary?${query}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (response) => {
        const payload = await response.json().catch(() => null)
        if (cancelled) return
        if (!response.ok || payload?.ok !== true || !payload.summary) setState({ status: 'unavailable', summary: null })
        else setState({ status: 'ready', summary: payload.summary })
      })
      .catch(() => { if (!cancelled) setState({ status: 'unavailable', summary: null }) })
    return () => { cancelled = true }
  }, [fetcher, period, token, year])

  if (!token) return null
  const summary = state.summary
  const threshold = summary?.eu_threshold
  const rows = Array.isArray(summary?.rows) ? summary.rows : []
  const regions = totalsByRegion(rows)
  const thisYear = new Date().getFullYear()

  return (
    <section className="admin-panel__sales" aria-labelledby="sales-summary-title">
      <h4 id="sales-summary-title">Försäljning och moms</h4>
      <div className="admin-panel__sales-filters">
        <label>
          År
          <select value={year} onChange={(event) => setYear(Number(event.target.value))}>
            {[thisYear, thisYear - 1, thisYear - 2].map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label>
          Period
          <select value={period} onChange={(event) => setPeriod(event.target.value)}>
            {Object.entries(PERIOD_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>
      {state.status === 'loading' ? <p role="status">Hämtar försäljning…</p> : null}
      {state.status === 'unavailable' ? <p role="status">Försäljningen kunde inte hämtas just nu.</p> : null}
      {state.status === 'ready' ? (
        <>
          {threshold ? (
            <p className={threshold.exceeded ? 'admin-panel__alert' : ''}>
              EU-tröskel (övriga EU, exkl. moms): i år {formatSek(threshold.current_year_minor)}, föregående år {formatSek(threshold.previous_year_minor)} av {formatSek(threshold.threshold_minor)}.
              {threshold.exceeded
                ? ' Tröskeln är överskriden: kundlandets moms krävs (OSS). Nya köp från övriga EU är pausade tills OSS är registrerat.'
                : ' Svensk moms gäller för övriga EU.'}
            </p>
          ) : null}
          {(summary.watched_countries || []).map((watch) => (
            <p key={`${watch.country}-${watch.subregion || ''}`} className={watch.reached ? 'admin-panel__alert' : ''}>
              {countryName(watch.country)}{watch.subregion ? ` ${watch.subregion}` : ''}: bevakningsgräns {formatSek(watch.watch_minor)}
              {watch.scope === 'worldwide_calendar_year' ? ' (global försäljning i år)'
                : watch.scope === 'strict' ? ' (12 månader, i år och i fjol)' : ' (senaste 12 månader)'}
              {watch.reached ? ' är nådd. Nya köp därifrån är pausade.' : '.'}
            </p>
          ))}
          <p>
            Totalt: {summary.totals?.payments ?? 0} betalningar, {formatSek(summary.totals?.incl_minor)} inkl. moms,
            {' '}{formatSek(summary.totals?.excl_minor)} exkl. moms, moms {formatSek(summary.totals?.vat_minor)}.
            {summary.totals?.needs_review ? ` ${summary.totals.needs_review} att granska.` : ''}
            {summary.totals?.evidence_conflicts ? ` ${summary.totals.evidence_conflicts} med ofullständigt eller motstridigt landsbevis.` : ''}
            {summary.logging_failures ? ` ${summary.logging_failures} loggningsfel.` : ''}
          </p>
          <ul className="admin-panel__sales-regions">
            {Object.keys(REGION_LABELS).map((key) => (
              <li key={key}>
                <strong>{REGION_LABELS[key]}</strong>: {regions[key]?.payments || 0} betalningar, {formatSek(regions[key]?.excl_minor || 0)} exkl. moms, moms {formatSek(regions[key]?.vat_minor || 0)}
              </li>
            ))}
          </ul>
          {rows.length ? (
            <div className="admin-panel__sales-table">
              <table>
                <caption>Per {PERIOD_LABELS[period].toLowerCase()}, region och land</caption>
                <thead>
                  <tr><th scope="col">Period</th><th scope="col">Region</th><th scope="col">Land</th><th scope="col">Antal</th><th scope="col">Inkl. moms</th><th scope="col">Exkl. moms</th><th scope="col">Moms</th></tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={`${row.period}-${row.region}-${row.country}-${row.subregion || ''}`}>
                      <td>{row.period}</td>
                      <td>{REGION_LABELS[row.region] || row.region}</td>
                      <td>{countryName(row.country)} ({row.subregion || row.country})</td>
                      <td>{row.payments}{row.needs_review ? ` (${row.needs_review} granskas)` : ''}</td>
                      <td>{formatSek(row.incl_minor)}</td>
                      <td>{row.excl_minor == null ? '–' : formatSek(row.excl_minor)}</td>
                      <td>{row.vat_minor == null ? '–' : formatSek(row.vat_minor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p>Inga betalningar under perioden.</p>}
        </>
      ) : null}
    </section>
  )
}
