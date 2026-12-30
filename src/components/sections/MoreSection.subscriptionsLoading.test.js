import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(new URL('./MoreSection.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../billing/PlanComparison.css', import.meta.url), 'utf8')
const article = source.slice(source.indexOf('id="abonnemang"'), source.indexOf('</article>', source.indexOf('id="abonnemang"')))

// Regression (29 Dec 2026): Home -> Choose a paid plan sometimes opened as a
// half view with only Withdraw from the contract and two Back buttons, because
// the plans were still loading and nothing visible was shown for them.
describe('Subscriptions page while the plans load', () => {
  it('shows the approved loading line and holds back Cancel and Withdraw until the plans are ready', () => {
    expect(article).toContain('onStatusChange={setPlansStatus}')
    expect(article).toContain('{plansLoading && !isAdmin ? <p className="subscriptions-loading" role="status">{t(\'billing.loading\')}</p> : null}')
    // Customers turn off renewal in Current plan; the separate section stays for admins only.
    expect(article).toContain('{plansLoading || !isAdmin ? null : <CancelSubscriptionSelfService')
    expect(article).toContain('{plansLoading ? null : <ContractWithdrawal key={`withdrawal-${userId}`}')
  })

  it('keeps Subscriptions open when the SumUp return address is read again', () => {
    expect(source).toContain("navigationIntent?.targetId || folderForCheckoutReturn(String(window.location.hash || '').replace(/^#/, ''))")
  })

  it('starts every visit in the loading state and only counts it on the Subscriptions page', () => {
    expect(source).toContain("const plansLoading = activeFolder === 'abonnemang' && plansStatus === 'loading'")
    expect(source).toContain("if (activeFolder !== 'abonnemang' && plansStatus !== 'loading') setPlansStatus('loading')")
  })

  it('keeps the spinner design and hides the second Back button while loading', () => {
    expect(css).toContain('.subscriptions-panel .subscriptions-loading::before')
    expect(css).toContain('border-top-color: #a78bfa;')
    expect(css).toContain('.more-hub-view:has(.subscriptions-panel.is-loading) .more-hub-back-bottom { display: none; }')
  })
})
