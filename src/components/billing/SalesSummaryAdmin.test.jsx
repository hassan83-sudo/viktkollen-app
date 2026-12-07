/* @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SalesSummaryAdmin from './SalesSummaryAdmin.jsx'
import { formatSek, totalsByRegion } from './salesSummaryFormat.js'

afterEach(cleanup)

const summary = {
  eu_threshold: { current_year_minor: 120000, exceeded: false, previous_year_minor: 0, threshold_minor: 9968000 },
  logging_failures: 0,
  rows: [
    { country: 'SE', excl_minor: 960, incl_minor: 1200, payments: 1, period_start: '2026-12-01', region: 'SE', vat_minor: 240 },
    { country: 'DE', excl_minor: 1520, incl_minor: 1900, payments: 1, period_start: '2026-12-01', region: 'EU', vat_minor: 380 },
    { country: 'NO', excl_minor: 2900, incl_minor: 2900, payments: 1, period_start: '2026-12-01', region: 'NON_EU', vat_minor: 0 },
  ],
  totals: { excl_minor: 5380, incl_minor: 6000, payments: 3, vat_minor: 620 },
  watched_countries: [{ country: 'NO', reached: false, scope: 'country_rolling_12m', watch_minor: 4000000 }],
}

describe('SalesSummaryAdmin', () => {
  it('summerar per region och formaterar kronor', () => {
    expect(formatSek(9968000)).toBe('99 680,00 kr')
    expect(totalsByRegion(summary.rows)).toEqual({
      EU: { excl_minor: 1520, incl_minor: 1900, payments: 1, vat_minor: 380 },
      NON_EU: { excl_minor: 2900, incl_minor: 2900, payments: 1, vat_minor: 0 },
      SE: { excl_minor: 960, incl_minor: 1200, payments: 1, vat_minor: 240 },
    })
  })

  it('hämtar med admintoken och visar tröskel, bevakning och totaler', async () => {
    const fetcher = vi.fn(async () => ({ json: async () => ({ ok: true, summary }), ok: true }))
    render(<SalesSummaryAdmin token="admin-token" fetcher={fetcher} />)
    expect(await screen.findByText(/EU-tröskel/)).toBeTruthy()
    expect(screen.getByText(/99 680,00 kr/)).toBeTruthy()
    expect(screen.getByText(/Totalt: 3 betalningar/)).toBeTruthy()
    expect(screen.getByText(/bevakningsgräns/)).toBeTruthy()
    const [url, options] = fetcher.mock.calls[0]
    expect(url).toMatch(/^\/api\/billing\/sales-summary\?from=\d{4}-01-01&period=month&to=\d{4}-12-31$/)
    expect(options.headers.Authorization).toBe('Bearer admin-token')
  })

  it('visar ingenting utan token och ett felmeddelande när servern nekar', async () => {
    const { container } = render(<SalesSummaryAdmin token="" fetcher={vi.fn()} />)
    expect(container.innerHTML).toBe('')
    cleanup()
    render(<SalesSummaryAdmin token="t" fetcher={async () => ({ json: async () => ({ ok: false }), ok: false })} />)
    await waitFor(() => expect(screen.getByText('Försäljningen kunde inte hämtas just nu.')).toBeTruthy())
  })
})
