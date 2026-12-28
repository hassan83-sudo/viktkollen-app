/* @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import NatureScanFeedback from './NatureScanFeedback.jsx'

const submitTestFeedback = vi.hoisted(() => vi.fn())
vi.mock('../../testFeedback/testFeedbackClient.js', () => ({ submitTestFeedback }))

const context = {
  result: { state: 'identified', category: 'animal', name: 'European robin', latin: 'Erithacus rubecula' },
  elapsedMs: 4100,
  timing: { attemptId: 'scan-1', marks: { analysis_returned: 4000 } },
}

afterEach(() => {
  cleanup()
  submitTestFeedback.mockReset()
})

describe('NatureScanFeedback', () => {
  it('starts with no answer selected and a compact two-column choice layout', () => {
    const { container } = render(<NatureScanFeedback context={context} />)
    fireEvent.click(screen.getByRole('button', { name: 'Was this identification correct?' }))
    const radios = screen.getAllByRole('radio')
    expect(radios).toHaveLength(5)
    expect(radios.every((input) => !input.checked)).toBe(true)
    expect(screen.getByRole('button', { name: 'Submit feedback' }).disabled).toBe(true)
    expect(container.querySelector('.nature-feedback-choices')).toBeTruthy()
  })

  it('omits AI model when the server did not send one', async () => {
    submitTestFeedback.mockResolvedValue({ ok: true })
    render(<NatureScanFeedback context={context} />)
    fireEvent.click(screen.getByRole('button', { name: 'Was this identification correct?' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Yes, correct' }))
    fireEvent.click(screen.getByRole('button', { name: 'Submit feedback' }))
    await screen.findByRole('status')
    expect(submitTestFeedback.mock.calls[0][0].comment).not.toMatch(/AI model:/)
  })

  it('includes the server analysis model only when it is present', async () => {
    submitTestFeedback.mockResolvedValue({ ok: true })
    render(<NatureScanFeedback context={{ ...context, analysisModel: 'gpt-nature-actual' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Was this identification correct?' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Not sure' }))
    fireEvent.click(screen.getByRole('button', { name: 'Submit feedback' }))
    await screen.findByRole('status')
    expect(submitTestFeedback.mock.calls[0][0].comment).toContain('AI model: gpt-nature-actual')
  })
})
