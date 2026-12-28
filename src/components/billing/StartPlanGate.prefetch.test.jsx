/* @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import StartPlanGate from './StartPlanGate.jsx'
import {
  clearStartPlanCaches,
  peekPrefetchedSubscription,
  prefetchStartPlanSubscription,
  resetStartPlanDecisionForTests,
  START_PLAN_PREFETCH_MAX_AGE_MS,
} from './startPlanDecision.js'
import { peekUsageSnapshot } from './subscriptionPageCache.js'
import { changeAppLanguage } from '../../i18n/index.js'

let userScope = 'user-a'
vi.mock('../../services/ai/aiAuthTransport.js', () => ({
  getCurrentAiAuthorization: async () => ({ ok: true, authorizationHeader: 'Bearer verified', userScope }),
}))

const entitledTrial = { trial: { used: false, eligible: true } }
const subscriptionCalls = mock => mock.mock.calls.filter(([url]) => String(url).endsWith('/subscription')).length
const answer = body => ({ ok: true, json: async () => body })

beforeEach(async () => {
  resetStartPlanDecisionForTests()
  userScope = 'user-a'
  await changeAppLanguage('en')
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

async function prefetch(userId, body, response = answer(body)) {
  const fetchMock = vi.fn(async () => response)
  prefetchStartPlanSubscription(userId, 'token-' + userId, fetchMock)
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled())
  await new Promise(resolve => setTimeout(resolve, 0))
  return fetchMock
}

it('shows the scan view in the first render when both answers are already here', async () => {
  await prefetch('user-a', { accessGranted: true })
  const fetchMock = vi.fn(async () => answer({ accessGranted: true }))
  vi.stubGlobal('fetch', fetchMock)

  render(<StartPlanGate userId="user-a" initialTrial={entitledTrial}><button>Scan</button></StartPlanGate>)
  expect(screen.getByRole('button', { name: 'Scan' })).toBeTruthy()
  expect(screen.queryByText(/Loading subscription/)).toBeNull()
  await new Promise(resolve => setTimeout(resolve, 20))
  expect(subscriptionCalls(fetchMock)).toBe(0)
})

it('applies the same rules to a prefetched answer: no access means no scan view', async () => {
  await prefetch('user-a', { accessGranted: false, subscription: { status: 'CANCELED' } })
  vi.stubGlobal('fetch', vi.fn(async () => answer({ accessGranted: false })))
  render(<StartPlanGate userId="user-a" initialTrial={entitledTrial}><button>Scan</button></StartPlanGate>)
  expect(screen.queryByRole('button', { name: 'Scan' })).toBeNull()
})

it('never uses an answer prefetched for another account', async () => {
  await prefetch('user-a', { accessGranted: true })
  userScope = 'user-b'
  const fetchMock = vi.fn(async () => answer({ accessGranted: false }))
  vi.stubGlobal('fetch', fetchMock)

  render(<StartPlanGate userId="user-b" initialTrial={entitledTrial}><button>Scan</button></StartPlanGate>)
  expect(screen.getByRole('status').textContent).toContain('Loading subscription')
  await waitFor(() => expect(subscriptionCalls(fetchMock)).toBe(1))
  expect(screen.queryByRole('button', { name: 'Scan' })).toBeNull()
})

it('drops prefetched answers and remembered decisions on sign-out and account change', async () => {
  await prefetch('user-a', { accessGranted: true })
  clearStartPlanCaches('')
  expect(peekPrefetchedSubscription('user-a')).toBeUndefined()

  await prefetch('user-a', { accessGranted: true })
  clearStartPlanCaches('user-b')
  expect(peekPrefetchedSubscription('user-a')).toBeUndefined()

  const fetchMock = vi.fn(async () => answer({ accessGranted: true }))
  vi.stubGlobal('fetch', fetchMock)
  render(<StartPlanGate userId="user-a" initialTrial={entitledTrial}><button>Scan</button></StartPlanGate>)
  expect(screen.getByRole('status').textContent).toContain('Loading subscription')
  await screen.findByRole('button', { name: 'Scan' })
  expect(subscriptionCalls(fetchMock)).toBe(1)
})

it('ignores an answer older than 15 seconds', async () => {
  let clock = 1_000
  const fetchMock = vi.fn(async () => answer({ accessGranted: true }))
  prefetchStartPlanSubscription('user-a', 'token-a', fetchMock, () => clock)
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(peekPrefetchedSubscription('user-a', () => clock)).toBeTruthy()
  clock += START_PLAN_PREFETCH_MAX_AGE_MS + 1
  expect(peekPrefetchedSubscription('user-a', () => clock)).toBeUndefined()
})

it('asks the server itself when the prefetch failed', async () => {
  await prefetch('user-a', null, { ok: false, json: async () => ({}) })
  const fetchMock = vi.fn(async () => answer({ accessGranted: true }))
  vi.stubGlobal('fetch', fetchMock)
  render(<StartPlanGate userId="user-a" initialTrial={entitledTrial}><button>Scan</button></StartPlanGate>)
  expect(screen.getByRole('status')).toBeTruthy()
  await screen.findByRole('button', { name: 'Scan' })
  expect(subscriptionCalls(fetchMock)).toBe(1)
})

it('lets an admin through when the admin answer arrives after the gate started', async () => {
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
  const view = render(<StartPlanGate userId="admin-1"><button>Scan</button></StartPlanGate>)
  expect(screen.getByRole('status')).toBeTruthy()
  view.rerender(<StartPlanGate isAdmin userId="admin-1"><button>Scan</button></StartPlanGate>)
  expect(await screen.findByRole('button', { name: 'Scan' })).toBeTruthy()
})

it('keeps the home background back until the start view can appear with it', () => {
  const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../App.css'), 'utf8')
  expect(css).toMatch(/#app-section-home\.is-active:has\(\.start-plan-pending\),\s*#app-section-home\.is-active:has\(> \.home-start-pending\)\s*\{\s*background-image: none;/)
  expect(css).toMatch(/#app-section-home\.is-active:has\(\.start-plan-pending\) > \*,\s*#app-section-home\.is-active:has\(> \.home-start-pending\) > \*\s*\{\s*visibility: hidden;/)
  expect(css).toMatch(/\.app-shell:has\(#app-section-home\.is-active \.start-plan-pending\) \.bottom-nav,\s*\.app-shell:has\(#app-section-home\.is-active > \.home-start-pending\) \.bottom-nav\s*\{/)
})

it('does not show Loading subscription as visible start copy', () => {
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
  render(<StartPlanGate userId="user-a"><button>Scan</button></StartPlanGate>)
  const status = screen.getByRole('status')
  expect(status.textContent).toContain('Loading subscription')
  expect(status.className).toMatch(/\bsr-only\b/)
  expect(status.className).toMatch(/\bstart-plan-pending\b/)
})

it('prepares subscription page plans in the background only when a paid plan can be chosen', async () => {
  const fetchMock = vi.fn(async (url) => {
    if (String(url).endsWith('/plans')) {
      return answer({ ok: true, comparison: { plans: [{ id: 'plan.prelim.sek.month.12', name: '12 kr' }] } })
    }
    if (String(url).endsWith('/usage')) {
      return answer({ ok: true, snapshot: { plan: { id: 'plan.free', name: 'Gratis' } } })
    }
    return answer({ ok: true, accessGranted: false, subscription: { status: 'NONE' } })
  })
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('requestIdleCallback', (cb) => {
    cb()
    return 1
  })
  render(<StartPlanGate userId="user-a" initialTrial={entitledTrial}><button>Scan</button></StartPlanGate>)
  expect(await screen.findByRole('button', { name: 'Choose a paid plan' })).toBeTruthy()
  await vi.waitFor(() => expect(peekUsageSnapshot('user-a')).toBeTruthy())
  expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/plans'))).toBe(true)
  expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/usage'))).toBe(true)
  expect(subscriptionCalls(fetchMock)).toBe(1)
})
