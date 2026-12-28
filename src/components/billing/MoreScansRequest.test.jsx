/* @vitest-environment jsdom */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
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
  it('hides the form when the customer is logged out', () => {
    const { container } = render(<MoreScansRequest />)
    expect(container.firstChild).toBeNull()
    expect(requestSupport).not.toHaveBeenCalled()
  })

  it('sends request_more_scans for a signed-in customer without changing quotas', async () => {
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

  it('links to Customer service after the request is sent', async () => {
    requestSupport.mockResolvedValue({ ok: true, ticket: { id: 'ticket-2', category: 'request_more_scans' } })
    const onOpenSupport = vi.fn()
    render(<MoreScansRequest isAuthenticated onOpenSupport={onOpenSupport} />)
    expect(screen.queryByRole('button', { name: 'Open Customer service' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Request more scans' }))
    fireEvent.change(screen.getByLabelText('How many scans do you need?'), { target: { value: '300' } })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'School project.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Open Customer service' }))
    expect(onOpenSupport).toHaveBeenCalledTimes(1)
    expect(requestSupport).toHaveBeenCalledTimes(1)
  })

  it('keeps Request more scans fields at 16px so iPhone does not auto-zoom', () => {
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'MoreScansRequest.css'), 'utf8')
    expect(css).toMatch(/\.more-scans-request input,\s*\.more-scans-request textarea \{\s*font-size:\s*16px;/)
    render(<MoreScansRequest isAuthenticated />)
    fireEvent.click(screen.getByRole('button', { name: 'Request more scans' }))
    expect(screen.getByLabelText('Message').closest('.more-scans-request')).toBeTruthy()
  })
})
