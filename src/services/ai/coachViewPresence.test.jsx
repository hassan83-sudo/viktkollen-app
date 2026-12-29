/** @vitest-environment jsdom */
import { StrictMode } from 'react'
import { act, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resetCoachViewPresenceForTests, useCoachViewOpen, useCoachViewPresence } from './coachViewPresence.js'
import { useDailyCoachRequest } from './useDailyCoachRequest.js'
import { useProactiveCoachRequest } from './useProactiveCoachRequest.js'

// Mirrors App.jsx: both automatic requests are enabled only while a coach view
// (CoachSection) is mounted.
function CoachView() {
  useCoachViewPresence(true)
  return <p>AI Coach</p>
}

function Shell({ coachOpen, daily, proactive }) {
  const open = useCoachViewOpen()
  useDailyCoachRequest({ userId: 'A', day: '2026-12-29', enabled: open, request: daily })
  useProactiveCoachRequest({ userId: 'A', enabled: open, requestKey: 'k1', request: proactive })
  return coachOpen ? <CoachView /> : <p>Home</p>
}

describe('AI Coach requests only while AI Coach is open (Sprint 4A)', () => {
  afterEach(() => resetCoachViewPresenceForTests())

  it('makes no AI Coach request on a plain app start', async () => {
    const daily = vi.fn(async () => ({ ok: true, data: { summary: 'x' } }))
    const proactive = vi.fn(async () => null)
    render(<StrictMode><Shell coachOpen={false} daily={daily} proactive={proactive} /></StrictMode>)
    await act(async () => {})
    expect(daily).not.toHaveBeenCalled()
    expect(proactive).not.toHaveBeenCalled()
  })

  it('requests once when AI Coach opens and not again when it is closed and reopened', async () => {
    let finish
    const daily = vi.fn(() => new Promise((resolve) => { finish = resolve }))
    const proactive = vi.fn(async () => null)
    const view = render(<StrictMode><Shell coachOpen={false} daily={daily} proactive={proactive} /></StrictMode>)
    view.rerender(<StrictMode><Shell coachOpen daily={daily} proactive={proactive} /></StrictMode>)
    await waitFor(() => expect(daily).toHaveBeenCalledTimes(1))
    expect(proactive).toHaveBeenCalledTimes(1)
    // Close and reopen while the first answer is still on its way, then after it.
    for (let round = 0; round < 3; round += 1) {
      view.rerender(<StrictMode><Shell coachOpen={false} daily={daily} proactive={proactive} /></StrictMode>)
      view.rerender(<StrictMode><Shell coachOpen daily={daily} proactive={proactive} /></StrictMode>)
    }
    await act(async () => finish({ ok: true, data: { summary: 'Hej' } }))
    view.rerender(<StrictMode><Shell coachOpen={false} daily={daily} proactive={proactive} /></StrictMode>)
    view.rerender(<StrictMode><Shell coachOpen daily={daily} proactive={proactive} /></StrictMode>)
    await act(async () => {})
    expect(daily).toHaveBeenCalledTimes(1)
    expect(proactive).toHaveBeenCalledTimes(1)
  })
})
