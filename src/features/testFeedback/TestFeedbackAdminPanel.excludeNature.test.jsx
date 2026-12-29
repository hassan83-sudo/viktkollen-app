/* @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const listTestFeedback = vi.hoisted(() => vi.fn())
const updateTestFeedback = vi.hoisted(() => vi.fn())
vi.mock('./testFeedbackClient.js', () => ({ listTestFeedback, updateTestFeedback }))

import TestFeedbackAdminPanel from './TestFeedbackAdminPanel.jsx'

const base = { version: 1, category: 'bug', rating: 'poor', created_at: '2026-12-28T10:00:00.000Z', user_email: 'a@example.com', admin_note: '' }
const reports = [
  { ...base, id: 'n1', status: 'open', features: ['other'], comment: 'Nature scan feedback\nAnswer: No, incorrect' },
  { ...base, id: 'o1', status: 'open', features: ['food-scan'], comment: 'Knappen svarar inte' },
  { ...base, id: 'o2', status: 'resolved', features: ['food-scan'], comment: 'Åtgärdat fel' },
]

afterEach(() => {
  cleanup()
  listTestFeedback.mockReset()
  updateTestFeedback.mockReset()
})

describe('Testfeedback under Tekniska fel', () => {
  it('leaves out Naturfeedback and counts only the other reports', async () => {
    listTestFeedback.mockResolvedValue({ ok: true, reports, summary: { total: 3, open: 2, resolved: 1, closed: 0, topFeatures: [] } })
    render(<TestFeedbackAdminPanel excludeNature />)
    expect(await screen.findByText('Knappen svarar inte')).toBeTruthy()
    expect(screen.queryByText(/Nature scan feedback/)).toBeNull()
    expect(screen.getByText('Totalt').nextSibling.textContent).toBe('2')
    expect(screen.getByText('Öppna').nextSibling.textContent).toBe('1')
    expect(screen.getByText(/Naturfeedback visas under AI-träffsäkerhet/)).toBeTruthy()
  })

  it('still shows every report when used without the option', async () => {
    listTestFeedback.mockResolvedValue({ ok: true, reports, summary: { total: 3, open: 2, resolved: 1, closed: 0, topFeatures: [] } })
    render(<TestFeedbackAdminPanel />)
    expect(await screen.findByText('Knappen svarar inte')).toBeTruthy()
    expect(screen.getByText('Totalt').nextSibling.textContent).toBe('3')
  })
})
