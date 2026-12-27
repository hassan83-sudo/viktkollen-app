// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import ContractWithdrawal from './ContractWithdrawal.jsx'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { resolvedLanguage: 'en' } }) }))
vi.mock('../../services/ai/aiAuthTransport.js', () => ({
  getCurrentAiAuthorization: async () => ({ ok: true, authorizationHeader: 'Bearer test', userScope: 'a' }),
  hasSameAiAuthUser: async () => true,
}))
afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const id = 'chk_0bb4c5fb587941b2a8c3d4e5f6a7b8c9'

async function openForm() {
  vi.stubEnv('VITE_BILLING_WITHDRAWAL_STAGING_ENABLED', 'true')
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, email: 'test@example.com', contracts: [
    { checkout_id: id, purchased_at: '2026-12-27T09:00:00Z' },
  ] }) }))
  render(<ContractWithdrawal isAuthenticated />)
  fireEvent.click(screen.getByRole('button', { name: /Withdraw|Ångra/ }))
  return screen.findByRole('button', { name: 'Copy the contract number' })
}

it('shows the whole chosen contract number and copies exactly that number', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  const copy = await openForm()
  expect(document.querySelector('.withdrawal-contract-number code').textContent).toBe(id)
  fireEvent.click(copy)
  expect(await screen.findByText('Copied')).toBeTruthy()
  expect(writeText).toHaveBeenCalledWith(id)
})

it('says clearly when copying fails', async () => {
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } })
  const copy = await openForm()
  fireEvent.click(copy)
  expect(await screen.findByText("Couldn't copy. Select the number and copy it manually.")).toBeTruthy()
})
