/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import AccountAccessAdmin from './AccountAccessAdmin.jsx'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function stubAccount(blocked = false) {
  const fetcher = vi.fn(async (_url, options) => ({
    ok: true,
    json: async () => ({ ok: true, account: { id: 'u1', email: 'kund@example.com', blocked: options?.method === 'POST' ? !blocked : blocked } }),
  }))
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}

async function loadAccount() {
  render(<AccountAccessAdmin token="t" />)
  fireEvent.change(screen.getByLabelText('Användar-ID'), { target: { value: 'u1' } })
  fireEvent.click(screen.getByRole('button', { name: 'Hämta konto' }))
  return screen.findByRole('button', { name: 'Spärra konto' })
}

it('asks in the app confirmation dialog, not window.confirm, before blocking an account', async () => {
  const fetcher = stubAccount(false)
  const confirmSpy = vi.fn(() => true)
  vi.stubGlobal('confirm', confirmSpy)
  const toggle = await loadAccount()
  fireEvent.click(toggle)
  const dialog = screen.getByRole('alertdialog', { name: 'Spärra konto' })
  expect(dialog.textContent).toContain('Spärra kund@example.com?')
  expect(confirmSpy).not.toHaveBeenCalled()
  expect(fetcher).toHaveBeenCalledTimes(1)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Spärra konto' }))
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2))
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({ action: 'set_account_access', target_user_id: 'u1', blocked: true })
  expect(await screen.findByText('Kontot är spärrat.')).toBeTruthy()
})

it('does nothing when the confirmation is cancelled', async () => {
  const fetcher = stubAccount(false)
  const toggle = await loadAccount()
  fireEvent.click(toggle)
  const dialog = screen.getByRole('alertdialog', { name: 'Spärra konto' })
  fireEvent.keyDown(dialog, { key: 'Escape' })
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(fetcher).toHaveBeenCalledTimes(1)
})
