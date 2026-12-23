/* @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import CancelSubscriptionSelfService from './CancelSubscriptionSelfService.jsx'
import { changeAppLanguage } from '../../i18n/index.js'

vi.mock('../../services/ai/aiAuthTransport.js', () => ({
  getCurrentAiAuthorization: async () => ({ ok: true, authorizationHeader: 'Bearer verified', userScope: 'customer' }),
  hasSameAiAuthUser: async () => true,
}))

const getSession = vi.fn()
vi.mock('../../services/supabaseClient.js', () => ({
  supabase: { auth: { getSession: (...args) => getSession(...args) } },
}))

let subscription
beforeEach(async () => {
  subscription = { plan_id: 'plan.prelim.sek.month.12', status: 'ACTIVE', current_period_end: '2027-01-02T00:00:00Z', cancel_at_period_end: false }
  getSession.mockResolvedValue({ data: { session: { access_token: 'session-token', user: { id: 'customer' } } } })
  await changeAppLanguage('en')
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function server() {
  return vi.fn(async (url, options) => {
    if (url === '/api/ai-help') {
      expect(JSON.parse(options.body)).toEqual({ confirmAction: 'schedule_cancel', confirmed: true })
      subscription.cancel_at_period_end = true
      return { ok: true, json: async () => ({ ok: true, outcome: 'verified', resolved: true }) }
    }
    return { ok: true, json: async () => ({ ok: true, accessGranted: true, subscription }) }
  })
}

it('offers one cancel button and still cancels through the verified server action', async () => {
  const request = server()
  vi.stubGlobal('fetch', request)
  render(<CancelSubscriptionSelfService isAuthenticated />)
  const buttons = await screen.findAllByRole('button', { name: 'Cancel subscription' })
  expect(buttons).toHaveLength(1)
  fireEvent.click(buttons[0])
  fireEvent.click(screen.getByRole('button', { name: /confirm/i }))
  await waitFor(() => expect(request.mock.calls.some(([url]) => url === '/api/ai-help')).toBe(true))
  expect(await screen.findByRole('status')).toBeTruthy()
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Cancel subscription' })).toBeNull())
})

it('offers no second cancellation once the plan already ends at the period end', async () => {
  subscription.cancel_at_period_end = true
  const request = server()
  vi.stubGlobal('fetch', request)
  const { container } = render(<CancelSubscriptionSelfService isAuthenticated />)
  await waitFor(() => expect(request).toHaveBeenCalled())
  await new Promise(resolve => setTimeout(resolve, 20))
  expect(screen.queryByRole('button', { name: 'Cancel subscription' })).toBeNull()
  expect(container.textContent).toBe('')
})
