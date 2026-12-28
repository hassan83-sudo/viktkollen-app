/* @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useTrialLocationGate } from './useTrialLocationGate.js'
import TrialLocationBlockScreen from './TrialLocationBlockScreen.jsx'
import { notifyLocationRestriction } from './trialLocationRestriction.js'
import { readFileSync } from 'node:fs'
import { SCAN_OWNER_USER_ID } from '../../../api/_shared/billing/scanOwnerAccounts.js'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
function Shell({ account = 'user-a', enabled = true, token = 'test-token' }) {
  const access = useTrialLocationGate({ userId: account, token, residence: 'US', region: 'US-CA', enabled })
  if (access.status === 'checking') return <p>Checking access</p>
  if (access.status === 'blocked') return <TrialLocationBlockScreen onBackToSignIn={() => {}} />
  return <nav><button>Home</button><button>Tips &amp; Updates</button><button>Customer service</button><button>Settings</button></nav>
}
it('denies the entire shell on location mismatch, with only the access message', async () => {
  const request = vi.fn(async () => ({ status: 403, json: async () => ({ error: { code: 'RESIDENCE_LOCATION_MISMATCH' } }) }))
  vi.stubGlobal('fetch', request)
  render(<Shell />)
  expect(screen.queryByRole('navigation')).toBeNull()
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toMatch(/^Access is unavailable/)
  expect(alert.textContent).toMatch(/more countries/)
  expect(alert.textContent).toMatch(/support@appsonthego\.se/)
  expect(screen.getByRole('button', { name: 'Back to sign in' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Home' })).toBeNull()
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
it('signs out through Back to sign in without exposing navigation', async () => {
  const onBackToSignIn = vi.fn()
  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 403, json: async () => ({ error: { code: 'RESIDENCE_LOCATION_MISMATCH' } }) })))
  render(<TrialLocationBlockScreen onBackToSignIn={onBackToSignIn} />)
  fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }))
  expect(onBackToSignIn).toHaveBeenCalledOnce()
})
it('bypasses the trial location UI gate for the owner account', async () => {
  const request = vi.fn(async () => ({ status: 403, json: async () => ({ error: { code: 'RESIDENCE_LOCATION_MISMATCH' } }) }))
  vi.stubGlobal('fetch', request)
  render(<Shell account={SCAN_OWNER_USER_ID} enabled={false} />)
  await waitFor(() => expect(screen.getByRole('navigation')).toBeTruthy())
  expect(request).not.toHaveBeenCalled()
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
  const guard = app.indexOf("if (trialLocation.status === 'blocked') return <TrialLocationBlockScreen onBackToSignIn={handleSignOut} />")
  expect(guard).toBeGreaterThan(0)
  expect(guard).toBeLessThan(app.indexOf('<BottomNavigation'))
  expect(guard).toBeLessThan(app.indexOf('<HomeSection'))
  expect(guard).toBeLessThan(app.indexOf('<OnboardingScreen'))
  expect(app).not.toMatch(/<p role="status">Checking access/)
  expect(app).toContain("trialLocation.status === 'checking'")
  expect(app).toContain('<AppLoadingScreen />')
})
