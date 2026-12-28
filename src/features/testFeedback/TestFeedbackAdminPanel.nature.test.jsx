/* @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const listTestFeedback = vi.hoisted(() => vi.fn())
const updateTestFeedback = vi.hoisted(() => vi.fn())
vi.mock('./testFeedbackClient.js', () => ({ listTestFeedback, updateTestFeedback }))

import TestFeedbackAdminPanel from './TestFeedbackAdminPanel.jsx'

const natureReport = {
  id: 'n1',
  version: 1,
  status: 'open',
  category: 'wrong_result',
  rating: 'poor',
  features: ['other'],
  created_at: '2026-12-28T10:00:00.000Z',
  user_email: 'a@example.com',
  admin_note: '',
  comment: [
    'Nature scan feedback',
    'Answer: No, incorrect',
    'Result: identified',
    'Category: animal',
    'Identification: Fox',
    'Scientific name: Vulpes vulpes',
    'Reference source: GBIF',
    'Analysis time: 3.1 s',
    'Customer comment: Not a fox',
  ].join('\n'),
}

afterEach(() => {
  cleanup()
  listTestFeedback.mockReset()
  updateTestFeedback.mockReset()
})

describe('Naturfeedback admin fields', () => {
  it('shows parsed analysis fields, omits missing AI model, and saves review_outcome separately from ticket status', async () => {
    listTestFeedback.mockResolvedValue({ ok: true, reports: [natureReport] })
    updateTestFeedback.mockResolvedValue({ ok: true })
    render(<TestFeedbackAdminPanel natureOnly />)
    await waitFor(() => expect(screen.getByText('Kundens svar')).toBeTruthy())
    expect(screen.getByText('No, incorrect')).toBeTruthy()
    expect(screen.getByText('Fox')).toBeTruthy()
    expect(screen.getByText('Vulpes vulpes')).toBeTruthy()
    expect(screen.getByText('GBIF')).toBeTruthy()
    expect(screen.queryByText('AI-modell')).toBeNull()
    expect(screen.getByLabelText('Granskningsutfall').value).toBe('unreviewed')
    fireEvent.change(screen.getByLabelText('Granskningsutfall'), { target: { value: 'confirmed_ai_error' } })
    const reportStatus = screen.getAllByLabelText('Status').find((select) => select.closest('article'))
    expect(reportStatus.value).toBe('open')
    fireEvent.click(screen.getByRole('button', { name: 'Spara' }))
    await waitFor(() => expect(updateTestFeedback).toHaveBeenCalledWith({
      adminNote: '',
      reportId: 'n1',
      reviewOutcome: 'confirmed_ai_error',
      status: 'open',
      version: 1,
    }))
    expect(screen.getByText('Öppna naturfeedback').parentElement.textContent).toContain('1')
  })
})
