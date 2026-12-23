/* @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import StartPlanGate from './StartPlanGate.jsx'
import { resetStartPlanDecisionForTests } from './startPlanDecision.js'
import { changeAppLanguage } from '../../i18n/index.js'

let userScope = 'user-a'
vi.mock('../../services/ai/aiAuthTransport.js', () => ({
  getCurrentAiAuthorization: async () => ({ ok: true, authorizationHeader: 'Bearer verified', userScope }),
}))

function server({ entitled }) {
  return vi.fn(async (url) => (url.endsWith('/trial')
    ? { ok: true, json: async () => ({ trial: { used: false, eligible: true } }) }
    : { ok: true, json: async () => ({ accessGranted: entitled }) }))
}

beforeEach(async () => {
  resetStartPlanDecisionForTests()
  userScope = 'user-a'
  await changeAppLanguage('en')
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('shows Home at once when the same account returns, and still checks the server again', async () => {
  const fetchMock = server({ entitled: true })
  vi.stubGlobal('fetch', fetchMock)
  const first = render(<StartPlanGate userId="user-a"><button>Scan</button></StartPlanGate>)
  expect(screen.getByRole('status').textContent).toContain('Loading subscription')
  expect(await screen.findByRole('button', { name: 'Scan' })).toBeTruthy()
  first.unmount()

  const callsBefore = fetchMock.mock.calls.length
  render(<StartPlanGate userId="user-a"><button>Scan</button></StartPlanGate>)
  expect(screen.getByRole('button', { name: 'Scan' })).toBeTruthy()
  expect(screen.queryByText(/Loading subscription/)).toBeNull()
  await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(callsBefore))
})

it('follows the server when access has ended since the last visit', async () => {
  vi.stubGlobal('fetch', server({ entitled: true }))
  const first = render(<StartPlanGate userId="user-a"><button>Scan</button></StartPlanGate>)
  await screen.findByRole('button', { name: 'Scan' })
  first.unmount()

  vi.stubGlobal('fetch', server({ entitled: false }))
  render(<StartPlanGate userId="user-a"><button>Scan</button></StartPlanGate>)
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Scan' })).toBeNull())
})

it('never reuses another account’s answer', async () => {
  vi.stubGlobal('fetch', server({ entitled: true }))
  const first = render(<StartPlanGate userId="user-a"><button>Scan</button></StartPlanGate>)
  await screen.findByRole('button', { name: 'Scan' })
  first.unmount()

  userScope = 'user-b'
  vi.stubGlobal('fetch', server({ entitled: false }))
  render(<StartPlanGate userId="user-b"><button>Scan</button></StartPlanGate>)
  expect(screen.queryByRole('button', { name: 'Scan' })).toBeNull()
  expect(screen.getByRole('status').textContent).toContain('Loading subscription')
})
