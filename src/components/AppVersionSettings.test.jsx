/* @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AppVersionSettings from './AppVersionSettings.jsx'
import PwaExperience from './PwaExperience.jsx'
import { APP_UPDATE_REQUEST, checkAppRelease, runningRelease } from '../services/appRelease.js'
import { beginAppUpdateBlock, resetAppUpdateGateForTests } from '../services/appUpdateGate.js'

const { reload } = vi.hoisted(() => ({ reload: vi.fn() }))
vi.mock('../registerServiceWorker.js', async (original) => ({ ...(await original()), reloadPage: reload }))

globalThis.IS_REACT_ACT_ENVIRONMENT = true

describe('app version prompts', () => {
  let root
  let container
  afterEach(() => {
    if (root) act(() => root.unmount())
    container?.remove()
    vi.unstubAllGlobals()
    resetAppUpdateGateForTests()
    reload.mockClear()
  })

  function serve(buildId) {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ buildId, version: '1.0.0' }) })))
  }

  async function render(showUpdateCard = true) {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root.render(<><PwaExperience showUpdateCard={showUpdateCard} /><AppVersionSettings /></>))
  }

  it('shows the home card only for a different build, and hides it when current', async () => {
    serve(runningRelease.buildId)
    await act(async () => checkAppRelease())
    await render()
    expect(container.querySelector('.pwa-banner.is-update')).toBeNull()
    expect(container.textContent).toContain('Your app is up to date')
    serve('new-build')
    await act(async () => checkAppRelease())
    expect(container.querySelector('.pwa-banner.is-update')?.textContent).toContain('New version available')
    serve(runningRelease.buildId)
    await act(async () => checkAppRelease())
    expect(container.querySelector('.pwa-banner.is-update')).toBeNull()
  })

  it('does not reload an active payment and retries once safe', async () => {
    serve('new-build')
    await act(async () => checkAppRelease())
    await render(false)
    expect(container.querySelector('.pwa-banner.is-update')).toBeNull()
    const release = beginAppUpdateBlock('payment')
    await act(async () => window.dispatchEvent(new Event(APP_UPDATE_REQUEST)))
    expect(reload).not.toHaveBeenCalled()
    release()
    await act(async () => window.dispatchEvent(new Event(APP_UPDATE_REQUEST)))
    expect(reload).toHaveBeenCalledTimes(1)
  })
})
