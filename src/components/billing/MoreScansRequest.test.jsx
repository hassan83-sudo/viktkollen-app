/* @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import MoreScansRequest from './MoreScansRequest.jsx'
import { requestSupport } from '../../features/aiHelp/supportClient.js'

vi.mock('../../features/aiHelp/supportClient.js', () => ({ requestSupport: vi.fn() }))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('MoreScansRequest', () => {
  it('sends a support ticket and confirms without granting scans', async () => {
    requestSupport.mockResolvedValue({ ok: true, ticket: { id: 'ticket-1', category: 'request_more_scans' } })
    render(<MoreScansRequest isAuthenticated />)
    fireEvent.click(screen.getByRole('button', { name: 'Request more scans' }))
    fireEvent.change(screen.getByLabelText('How many scans do you need?'), { target: { value: '900' } })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'We host a workshop.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }))
    await waitFor(() => {
      expect(requestSupport).toHaveBeenCalledWith({
        command: expect.objectContaining({
          action: 'create',
          category: 'request_more_scans',
          message: 'Requested scans: 900\n\nWe host a workshop.',
        }),
      })
    })
    expect(await screen.findByText('Your request has been sent. We will get back to you as soon as possible.')).toBeTruthy()
    expect(JSON.stringify(requestSupport.mock.calls)).not.toMatch(/checkout|plan_id|quota/)
  })
})
