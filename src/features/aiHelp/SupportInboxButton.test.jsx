/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('./supportUnread.js', () => ({ useSupportUnreadCount: () => 2 }))
const { default: SupportInboxButton } = await import('./SupportInboxButton.jsx')

afterEach(cleanup)

it('names the admin support inbox in English with the unread count', () => {
  render(<SupportInboxButton userId="admin-1" onOpen={() => {}} />)
  expect(screen.getByRole('button', { name: 'Support messages, 2 unread' })).toBeTruthy()
})
