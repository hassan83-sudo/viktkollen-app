/* @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import AccountAccessAdmin from './AccountAccessAdmin.jsx'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
it('looks up, blocks and reactivates the selected account after confirmation', async () => {
  const id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
  const fetcher = vi.fn(async (_url, options) => ({
    ok: true, json: async () => ({ ok: true, account: { id, email: 'test@example.test', blocked: options.method === 'POST' && JSON.parse(options.body).blocked } }),
  }))
  vi.stubGlobal('fetch', fetcher)
  vi.stubGlobal('confirm', vi.fn(() => true))
  render(<AccountAccessAdmin token="admin-token" />)
  fireEvent.change(screen.getByLabelText('Användar-ID'), { target: { value: id } })
  fireEvent.click(screen.getByRole('button', { name: 'Hämta konto' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Spärra konto' }))
  await screen.findByText('Kontot är spärrat.')
  expect(JSON.parse(fetcher.mock.calls.at(-1)[1].body)).toEqual({ action: 'set_account_access', target_user_id: id, blocked: true })
  fireEvent.click(screen.getByRole('button', { name: 'Återaktivera konto' }))
  await waitFor(() => expect(screen.getByText('Kontot är återaktiverat.')).toBeTruthy())
  expect(JSON.parse(fetcher.mock.calls.at(-1)[1].body).blocked).toBe(false)
})
