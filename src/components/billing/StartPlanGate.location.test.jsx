/* @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import StartPlanGate from './StartPlanGate.jsx'
vi.mock('../../services/ai/aiAuthTransport.js', () => ({ getCurrentAiAuthorization: async () => ({ ok: true, authorizationHeader: 'Bearer verified' }) }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
it('does not render a trial or paid-plan action when the new trial location is rejected', async () => {
  vi.stubGlobal('fetch', vi.fn(async url => url.endsWith('/trial')
    ? { ok: false, status: 403, json: async () => ({ error: { code: 'RESIDENCE_LOCATION_MISMATCH' } }) }
    : { ok: true, json: async () => ({ accessGranted: false }) }))
  render(<StartPlanGate><button>Scan</button></StartPlanGate>)
  expect((await screen.findByRole('alert')).textContent).toMatch(/free trial is unavailable/i)
  expect(screen.queryByRole('button')).toBeNull()
})
it('keeps already entitled users able to access their existing service', async () => {
  vi.stubGlobal('fetch', vi.fn(async url => url.endsWith('/trial')
    ? { ok: true, json: async () => ({ trial: { used: true, eligible: false } }) }
    : { ok: true, json: async () => ({ accessGranted: true }) }))
  render(<StartPlanGate><button>Scan</button></StartPlanGate>)
  expect(await screen.findByRole('button', { name: 'Scan' })).toBeTruthy()
})
