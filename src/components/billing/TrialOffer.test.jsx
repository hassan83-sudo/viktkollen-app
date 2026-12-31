/* @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import TrialOffer from './TrialOffer.jsx'

// Installed web app mode block (src/services/webAppModeBlock.js): these tests
// cover the behaviour with the block switched off; tests that switch it on
// set webAppBlock.enabled = true.
const webAppBlock = vi.hoisted(() => ({ enabled: false }))
vi.mock('../../services/webAppModeBlock.js', async (importOriginal) => ({
  ...(await importOriginal()),
  isWebAppModeBlockEnabled: () => webAppBlock.enabled,
}))

vi.mock('../../services/ai/aiAuthTransport.js', () => ({ getCurrentAiAuthorization: async () => ({ ok: true, authorizationHeader: 'Bearer verified', userScope: 'account' }) }))

function stubIphone() {
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1', maxTouchPoints: 0 })
}

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('explicit trial offer', () => {
  it('starts only on click, never sends payment details, and refreshes access after success', async () => {
    const onStarted = vi.fn()
    const fetcher = vi.fn(async (_url, init = {}) => ({ ok: true, json: async () => init.method === 'POST' ? { ok: true } : { trial: { eligible: true } } }))
    vi.stubGlobal('fetch', fetcher)
    stubIphone()
    render(<TrialOffer onStarted={onStarted} />)
    const button = await screen.findByRole('button', { name: 'Start 30 days free' })
    expect(fetcher.mock.calls.every(([, init]) => init.method !== 'POST')).toBe(true)
    expect(screen.getByText(/No payment details/)).toBeTruthy()
    expect(screen.getByText('Important information for iPhone users')).toBeTruthy()
    expect(screen.getByText(/turn off Open as Web App/)).toBeTruthy()
    expect(screen.getByText(/close InfoOnTheGo and contact Customer Service/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Full picture and video guide' }).getAttribute('href')).toBe('#tips-install-guide')
    fireEvent.click(button)
    await waitFor(() => expect(onStarted).toHaveBeenCalledOnce())
    const post = fetcher.mock.calls.find(([, init]) => init.method === 'POST')
    expect(post[0]).toBe('/api/billing/trial')
    expect(post[1]).toEqual({ method: 'POST', headers: { Authorization: 'Bearer verified' } })
    expect(await screen.findByText(/Your trial has started/)).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })
  it('removes the start action after a mismatch and never offers an override', async () => {
    const onStarted = vi.fn()
    const fetcher = vi.fn(async (_url, init = {}) => init.method !== 'POST'
      ? { ok: true, json: async () => ({ trial: { eligible: true } }) }
      : { status: 403, ok: false, json: async () => ({ error: { code: 'RESIDENCE_LOCATION_MISMATCH' } }) })
    vi.stubGlobal('fetch', fetcher)
    render(<TrialOffer onStarted={onStarted} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Start 30 days free' }))
    expect(await screen.findByText(/Access is unavailable/)).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
    expect(onStarted).not.toHaveBeenCalled()
  })
  it('does not show a start action when the initial location is restricted', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 403, json: async () => ({ error: { code: 'RESIDENCE_LOCATION_MISMATCH' } }) })))
    render(<TrialOffer />)
    expect(await screen.findByText(/Access is unavailable/)).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })
  it('hides the action for an account that has already used its trial', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ trial: { eligible: false, used: true } }) })))
    render(<TrialOffer />)
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce())
    expect(screen.queryByRole('button')).toBeNull()
  })
  it('shows the server conflict and does not grant local access', async () => {
    const onStarted = vi.fn()
    vi.stubGlobal('fetch', vi.fn(async (_url, init = {}) => ({ ok: init.method !== 'POST', json: async () => init.method === 'POST' ? { error: { code: 'TRIAL_ALREADY_USED' } } : { trial: { eligible: true } } })))
    render(<TrialOffer onStarted={onStarted} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Start 30 days free' }))
    expect(await screen.findByText('This account has already used its trial.')).toBeTruthy()
    expect(onStarted).not.toHaveBeenCalled()
  })
  it('does not show the iPhone notice on Android', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/131.0 Mobile Safari/537.36', maxTouchPoints: 5 })
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ trial: { eligible: true } }) })))
    render(<TrialOffer />)
    expect(await screen.findByRole('button', { name: 'Start 30 days free' })).toBeTruthy()
    expect(screen.queryByText('Important information for iPhone users')).toBeNull()
  })
})

describe('explicit trial offer while installed web app mode is blocked', () => {
  afterEach(() => { webAppBlock.enabled = false })

  it('shows the general web app notice on Android without claiming camera issues there', async () => {
    webAppBlock.enabled = true
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/131.0 Mobile Safari/537.36', maxTouchPoints: 5 })
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ trial: { eligible: true } }) })))
    render(<TrialOffer />)
    expect(await screen.findByRole('button', { name: 'Start 30 days free' })).toBeTruthy()
    expect(screen.getByText('Important information about web app mode')).toBeTruthy()
    const notice = document.querySelector('.web-app-block-notice').textContent
    expect(notice).toContain('temporarily unavailable on all devices')
    expect(notice).toContain('During testing on iPhone')
    expect(notice).toContain('It is not a guarantee against all camera issues.')
    expect(notice).not.toContain('Open as Web App turned off')
  })

  it('adds the Home Screen shortcut line on iPhone', async () => {
    webAppBlock.enabled = true
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1', maxTouchPoints: 0 })
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ trial: { eligible: true } }) })))
    render(<TrialOffer />)
    expect(await screen.findByRole('button', { name: 'Start 30 days free' })).toBeTruthy()
    expect(document.querySelector('.web-app-block-notice').textContent).toContain('Open as Web App turned off')
  })
})

