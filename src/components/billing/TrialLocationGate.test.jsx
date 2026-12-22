/* @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { useTrialLocationGate } from './useTrialLocationGate.js'
import TrialLocationBlockScreen from './TrialLocationBlockScreen.jsx'
import { notifyLocationRestriction } from './trialLocationRestriction.js'
import { readFileSync } from 'node:fs'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
function Shell({ account = 'user-a', enabled = true }) {
  const access = useTrialLocationGate({ userId: account, token: 'test-token', residence: 'US', region: 'US-CA', enabled })
  if (access.status === 'checking') return <p>Checking access</p>
  if (access.status === 'blocked') return <TrialLocationBlockScreen />
  return <nav><button>Home</button><button>Tips &amp; Updates</button><button>Customer service</button><button>Settings</button></nav>
}
it('denies the entire shell on location mismatch, with only the access message', async () => {
  const request = vi.fn(async () => ({ status: 403, json: async () => ({ error: { code: 'RESIDENCE_LOCATION_MISMATCH' } }) }))
  vi.stubGlobal('fetch', request)
  render(<Shell />)
  expect(screen.queryByRole('navigation')).toBeNull()
  expect((await screen.findByRole('alert')).textContent).toMatch(/^Access is unavailable/)
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.queryByRole('navigation')).toBeNull()
  expect(request).toHaveBeenCalledOnce()
})
it('locks all open navigation after a later trial rejection, only for the current account', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ trial: { eligible: true } }) })))
  render(<Shell />)
  expect(await screen.findByRole('button', { name: 'Settings' })).toBeTruthy()
  act(() => notifyLocationRestriction('user-b'))
  expect(screen.queryByRole('alert')).toBeNull()
  act(() => notifyLocationRestriction('user-a'))
  expect(screen.getByRole('alert')).toBeTruthy()
  expect(screen.queryByRole('navigation')).toBeNull()
})
it('bypasses the trial location UI gate for a verified admin', async () => {
  const request = vi.fn()
  vi.stubGlobal('fetch', request)
  render(<Shell enabled={false} />)
  await waitFor(() => expect(screen.getByRole('navigation')).toBeTruthy())
  expect(request).not.toHaveBeenCalled()
})
it('places the global return before the actual app navigation and account screens', () => {
  const app = readFileSync('src/App.jsx', 'utf8')
  const guard = app.indexOf("if (trialLocation.status === 'blocked') return <TrialLocationBlockScreen />")
  expect(guard).toBeGreaterThan(0)
  expect(guard).toBeLessThan(app.indexOf('<BottomNavigation'))
  expect(guard).toBeLessThan(app.indexOf('<HomeSection'))
  expect(guard).toBeLessThan(app.indexOf('<OnboardingScreen'))
})
