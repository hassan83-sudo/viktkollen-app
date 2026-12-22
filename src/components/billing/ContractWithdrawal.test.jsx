// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import ContractWithdrawal from './ContractWithdrawal.jsx'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { resolvedLanguage: 'sv' } }) }))
vi.mock('../../services/ai/aiAuthTransport.js', () => ({
  getCurrentAiAuthorization: async () => ({ ok: true, authorizationHeader: 'Bearer test', userScope: 'a' }),
  hasSameAiAuthUser: async () => true,
}))
afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('requires explicit confirmation and reports a saved receipt separately from email', async () => {
  vi.stubEnv('VITE_BILLING_WITHDRAWAL_STAGING_ENABLED', 'true')
  const fetcher = vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true, email: 'test@example.com', contracts: [
      { checkout_id: 'p-123', purchased_at: '2026-12-14T09:00:00Z' },
    ] }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true, emailAccepted: false, receipt: { id: 'ref-123' } }) })
  vi.stubGlobal('fetch', fetcher)
  render(<ContractWithdrawal isAuthenticated />)
  fireEvent.click(screen.getByRole('button', { name: 'Ångra avtalet' }))
  fireEvent.change(await screen.findByLabelText('Ditt namn'), { target: { value: 'Test Kund' } })
  fireEvent.click(screen.getByRole('button', { name: 'Granska ångerbegäran' }))
  expect(fetcher).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: 'Bekräfta och skicka' }))
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('ref-123'))
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({ checkoutId: 'p-123', confirm: true, receiptMethod: 'email' })
  expect(screen.getByText(/E-postutskicket är ännu inte bekräftat/)).toBeTruthy()
})

it('shows Spanish public-form copy when language is es', () => {
  vi.stubEnv('VITE_BILLING_WITHDRAWAL_PRODUCTION_ENABLED', 'true')
  render(<ContractWithdrawal isAuthenticated={false} language="es" />)
  expect(screen.getByRole('heading', { name: 'Botón de Arrepentimiento' })).toBeTruthy()
  expect(screen.getByLabelText('Tu nombre')).toBeTruthy()
})

it('shows accessible placeholders for the public form and keeps them when a field is cleared', () => {
  vi.stubEnv('VITE_BILLING_WITHDRAWAL_PRODUCTION_ENABLED', 'true')
  render(<ContractWithdrawal isAuthenticated={false} language="en" />)
  const email = screen.getByPlaceholderText('Email address')
  expect(email).toBe(screen.getByLabelText('Email address'))
  expect(screen.getByPlaceholderText('Purchase reference number')).toBe(screen.getByLabelText('Purchase reference number'))
  expect(screen.getByPlaceholderText('Your name')).toBe(screen.getByLabelText('Your name'))
  fireEvent.change(email, { target: { value: 'test@example.com' } })
  expect(email.value).toBe('test@example.com')
  fireEvent.change(email, { target: { value: '' } })
  expect(email.value).toBe('')
  expect(email.placeholder).toBe('Email address')
})

it('does not expose the action when the Preview feature flag is off', () => {
  vi.stubEnv('VITE_BILLING_WITHDRAWAL_STAGING_ENABLED', 'false')
  render(<ContractWithdrawal isAuthenticated />)
  expect(screen.queryByRole('button', { name: 'Ångra avtalet' })).toBeNull()
})
