/* @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const listTestFeedback = vi.hoisted(() => vi.fn())
vi.mock('./testFeedbackClient.js', () => ({ listTestFeedback, updateTestFeedback: vi.fn() }))

import TestFeedbackAdminPanel from './TestFeedbackAdminPanel.jsx'

afterEach(() => {
  cleanup()
  listTestFeedback.mockReset()
})

describe('Naturfeedback admin fields', () => {
  it('shows parsed analysis fields, omits missing AI model, and keeps review_outcome read-only', async () => {
    listTestFeedback.mockResolvedValue({
      ok: true,
      reports: [
        {
          id: 'n1',
          version: 1,
          status: 'open',
          category: 'wrong_result',
          rating: 'poor',
          features: ['other'],
          created_at: '2026-12-28T10:00:00.000Z',
          user_email: 'a@example.com',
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
        },
      ],
    })
    render(<TestFeedbackAdminPanel natureOnly />)
    await waitFor(() => expect(screen.getByText('Kundens svar')).toBeTruthy())
    expect(screen.getByText('No, incorrect')).toBeTruthy()
    expect(screen.getByText('Fox')).toBeTruthy()
    expect(screen.getByText('Vulpes vulpes')).toBeTruthy()
    expect(screen.getByText('GBIF')).toBeTruthy()
    expect(screen.queryByText('AI-modell')).toBeNull()
    expect(screen.getByText(/Granskningsutfall/)).toBeTruthy()
    expect(screen.getByText(/Ej granskad/)).toBeTruthy()
    expect(screen.getByText(/review_outcome är reserverad/)).toBeTruthy()
    expect(screen.getByText('Öppna naturfeedback').parentElement.textContent).toContain('1')
  })
})
