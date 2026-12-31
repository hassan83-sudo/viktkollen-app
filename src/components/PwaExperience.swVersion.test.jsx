/* @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  SW_VERSION_STORAGE_KEY,
  controllerChangeReloadAction,
  isSameServiceWorkerVersion,
  readServiceWorkerVersion,
} from '../registerServiceWorker.js'

const reloadPage = vi.fn()
const waitingWorker = { postMessage: vi.fn() }

vi.mock('../registerServiceWorker.js', async (importOriginal) => ({
  ...(await importOriginal()),
  reloadPage: () => reloadPage(),
  registerServiceWorker: () => Promise.resolve({ registered: true, registration: { waiting: waitingWorker, update: () => Promise.resolve() }, cleanup: () => {} }),
}))
vi.mock('../services/appRelease.js', async (importOriginal) => ({
  ...(await importOriginal()),
  checkAppRelease: () => Promise.resolve({ available: true, required: false }),
}))

const { default: PwaExperience } = await import('./PwaExperience.jsx')
const { requestAppReleaseUpdate } = await import('../services/appRelease.js')

globalThis.IS_REACT_ACT_ENVIRONMENT = true

// A MessageChannel that answers on the next microtask, like a real worker.
class FakeChannel {
  constructor() {
    const port1 = { onmessage: null }
    this.port1 = port1
    this.port2 = { postMessage: (data) => queueMicrotask(() => port1.onmessage?.({ data })) }
  }
}

function worker(version) {
  return {
    postMessage(message, ports = []) {
      if (message?.type === 'GET_SW_VERSION' && version) ports[0]?.postMessage({ type: 'SW_VERSION', version })
    },
  }
}

const settle = async () => {
  for (let i = 0; i < 6; i += 1) await act(async () => { await Promise.resolve() })
}

describe('service worker version helpers', () => {
  it('reads the version the worker answers, and gives "" for an older worker without the answer', async () => {
    expect(await readServiceWorkerVersion(worker('2026-12-31.1'), { Channel: FakeChannel })).toBe('2026-12-31.1')
    expect(await readServiceWorkerVersion(worker(''), { Channel: FakeChannel, timeoutMs: 10 })).toBe('')
    expect(await readServiceWorkerVersion(null, { Channel: FakeChannel })).toBe('')
    expect(await readServiceWorkerVersion(worker('bad value with spaces'), { Channel: FakeChannel })).toBe('')
  })

  it('treats only two equal, known versions as the same', () => {
    expect(isSameServiceWorkerVersion('a', 'a')).toBe(true)
    expect(isSameServiceWorkerVersion('a', 'b')).toBe(false)
    expect(isSameServiceWorkerVersion('', '')).toBe(false)
    expect(isSameServiceWorkerVersion('a', '')).toBe(false)
  })

  it('never reloads for the same version', () => {
    expect(controllerChangeReloadAction({ activeElement: { tagName: 'BODY' }, hadControllerAtStart: true, sameVersion: true })).toBe('none')
  })
})

describe('take-over by a worker with the same or a new version', () => {
  let container
  let root
  let serviceWorker

  async function start(controller) {
    serviceWorker = new EventTarget()
    serviceWorker.controller = controller
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: serviceWorker })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root.render(<PwaExperience showUpdateCard />))
    await settle()
  }

  async function takeOver(next) {
    serviceWorker.controller = next
    await act(async () => serviceWorker.dispatchEvent(new Event('controllerchange')))
    await settle()
  }

  beforeEach(() => {
    reloadPage.mockClear()
    waitingWorker.postMessage.mockClear()
    vi.stubGlobal('MessageChannel', FakeChannel)
    window.localStorage.removeItem(SW_VERSION_STORAGE_KEY)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    delete navigator.serviceWorker
    window.localStorage.removeItem(SW_VERSION_STORAGE_KEY)
    vi.unstubAllGlobals()
  })

  it('does not reload when Chrome reinstalls the same worker again and again', async () => {
    await start(worker('2026-12-31.1'))
    for (let i = 0; i < 4; i += 1) await takeOver(worker('2026-12-31.1'))
    expect(reloadPage).not.toHaveBeenCalled()
  })

  it('reloads once when a worker with a new version takes over', async () => {
    await start(worker('2026-12-31.1'))
    await takeOver(worker('2027-01-15.1'))
    expect(reloadPage).toHaveBeenCalledTimes(1)
  })

  it('reloads once when today\'s older worker (no version answer) is replaced, as before', async () => {
    await start(worker(''))
    await takeOver(worker('2026-12-31.1'))
    expect(reloadPage).toHaveBeenCalledTimes(1)
  })

  it('uses the last known version when the start answer has not arrived yet', async () => {
    window.localStorage.setItem(SW_VERSION_STORAGE_KEY, '2026-12-31.1')
    await start(worker(''))
    await takeOver(worker('2026-12-31.1'))
    expect(reloadPage).not.toHaveBeenCalled()
  })

  it('reloads for a real update after a same-version take-over in the same session', async () => {
    await start(worker('2026-12-31.1'))
    await takeOver(worker('2026-12-31.1'))
    await takeOver(worker('2027-01-15.1'))
    expect(reloadPage).toHaveBeenCalledTimes(1)
  })

  it('Update now always reloads, also when the waiting worker has the same version', async () => {
    await start(worker('2026-12-31.1'))
    await act(async () => { requestAppReleaseUpdate() })
    await settle()
    expect(waitingWorker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    await takeOver(worker('2026-12-31.1'))
    expect(reloadPage).toHaveBeenCalledTimes(1)
  })

  it('never reloads on a first visit, when no worker controlled the page', async () => {
    await start(null)
    await takeOver(worker('2026-12-31.1'))
    expect(reloadPage).not.toHaveBeenCalled()
  })
})
