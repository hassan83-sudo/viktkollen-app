/* @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n/index.js'
import { translationResources } from '../i18n/resources.js'

vi.mock('../services/supabaseClient.js', () => ({ supabase: { auth: { resend: vi.fn() } } }))
vi.mock('../services/marketTestSignup.js', () => ({ signupTestCountry: () => Promise.resolve('') }))

const { default: AuthPanel } = await import('./AuthPanel.jsx')

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let container
let root

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function click(element) {
  act(() => element.dispatchEvent(new MouseEvent('click', { bubbles: true })))
}

async function openSignUp(language) {
  await act(() => i18n.changeLanguage(language))
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root.render(<AuthPanel authStatus={{ authEnabled: true, configured: true }} onSignIn={() => {}} />))
  const createButton = [...container.querySelectorAll('button')].find((b) => /Create account|Skapa konto/.test(b.textContent))
  click(createButton)
}

describe('sign-up texts', () => {
  it('keeps the form compact and full signup information available on demand', async () => {
    await openSignUp('en')
    const text = container.textContent
    expect(text).toContain('Country of residence')
    expect(container.querySelector('.welcome-shell--signup')).not.toBeNull()
    expect(container.querySelector('.welcome-subtitle--auth-intro')).toBeNull()
    const disclosure = container.querySelector('.signup-more-information')
    expect(disclosure.open).toBe(false)
    expect(disclosure.querySelector('summary').textContent).toBe('More information')
    expect(container.querySelector('.plan-compare-country').textContent).toContain('Payments are made in Swedish kronor (SEK).')
    expect(container.querySelector('.plan-compare-country').textContent).not.toContain('currency conversion fee')
    expect(disclosure.textContent).toContain('currency conversion fee')
    expect(text).toContain("We're working to make InfoOnTheGo available in more countries.")
    expect(text).toContain("Payments are made in Swedish kronor (SEK). Your bank or card issuer may charge a currency conversion fee, typically 0–3% or more. Additional local taxes or fees may apply. Please check your bank's terms.")
    expect(text).toContain('Your account details are stored by our hosting providers in the EU and the US.')
    expect(container.querySelector('.signup-legal-links').textContent).toContain('Purchase Terms · Privacy Policy')
    expect(text).toContain('InfoOnTheGo is available to customers aged 18 or older in supported countries.')
  })

  it('opens the Purchase Terms and Privacy Policy before an account exists', async () => {
    await openSignUp('en')
    const link = (name) => [...container.querySelectorAll('button.signup-legal-link')].find((b) => b.textContent === name)
    click(link('Purchase Terms'))
    let dialog = container.querySelector('[role="dialog"]')
    expect(dialog.getAttribute('aria-label')).toBe('Purchase terms')
    expect(dialog.textContent).toContain('support@appsonthego.se')
    click([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Close'))
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    click(link('Privacy Policy'))
    dialog = container.querySelector('[role="dialog"]')
    expect(dialog.textContent).toContain('Supabase (EU) and Vercel (USA)')
  })

  it('has matching Swedish texts with 0–3 % spelled the Swedish way', () => {
    const sv = translationResources.sv.settings.billing
    expect(sv.signupMoreCountries).toBe('Vi arbetar på att göra InfoOnTheGo tillgängligt i fler länder.')
    expect(sv.signupCurrencyNotice).toContain('vanligtvis 0–3 % eller mer')
    expect(translationResources.en.settings.billing.signupCurrencyNotice).toContain('typically 0–3% or more')
    expect(sv.signupStorage).toBe('Dina kontouppgifter lagras hos våra driftleverantörer i EU och USA.')
    expect(sv.signupLegal).toContain('<terms>köpvillkor</terms>')
    expect(sv.signupLegal).toContain('<privacy>integritetspolicy</privacy>')
    expect(sv.signupAge).toBe('InfoOnTheGo är tillgängligt för kunder som är 18 år eller äldre i länder som stöds.')
  })
})
