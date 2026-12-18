/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n/index.js'
import BottomNavigation from './BottomNavigation.jsx'
import { requestSupport } from '../../features/aiHelp/supportClient.js'
import { resetCustomerSupportPollerForTests } from '../../features/aiHelp/supportTicketPoller.js'

vi.mock('../../features/aiHelp/supportClient.js', () => ({ requestSupport: vi.fn() }))

describe('bottom navigation support unread badge', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('sv')
    window.localStorage.clear()
    vi.clearAllMocks()
  })
  afterEach(() => { resetCustomerSupportPollerForTests(); cleanup() })

  it('marks Kundtjänst when there is an unread support reply', async () => {
    requestSupport.mockResolvedValue({
      ok: true,
      tickets: [{
        id: 't1',
        status: 'answered',
        thread: [
          { role: 'customer', message: 'Hjälp' },
          { role: 'support', message: 'Svar' },
        ],
      }],
    })
    render(<BottomNavigation activeSection="home" userId="acct-1" onSectionChange={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('1')).toBeTruthy())
    const support = screen.getByRole('link', { name: /Kundtjänst/ })
    expect(support.textContent).toContain('olästa svar')
    expect(support.querySelector('.nav-unread')?.textContent).toBe('1')
  })
})
