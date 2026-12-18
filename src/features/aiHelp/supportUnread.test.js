/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest'
import {
  compareCustomerTickets,
  customerTicketStatus,
  markSupportRead,
  supportReplyCount,
  totalUnreadSupportReplies,
  unreadSupportReplies,
} from './supportUnread.js'

const ticket = (status, replies, created = '2026-12-07') => ({
  id: `t-${status}-${replies}-${created}`,
  status,
  created_at: created,
  thread: [
    { role: 'customer', message: 'Fråga' },
    ...Array.from({ length: replies }, () => ({ role: 'support', message: 'Svar' })),
  ],
})

describe('support unread and customer status', () => {
  it('counts only support replies as unread until the customer opens the ticket', () => {
    const userId = 'acct-1'
    const open = ticket('open', 2)
    expect(supportReplyCount(open)).toBe(2)
    expect(unreadSupportReplies(userId, open)).toBe(2)
    markSupportRead(userId, open)
    expect(unreadSupportReplies(userId, open)).toBe(0)
    expect(totalUnreadSupportReplies(userId, [open, ticket('answered', 1)])).toBe(1)
  })

  it('maps queue status to waiting, answered or closed for customers', () => {
    expect(customerTicketStatus({ status: 'open' })).toBe('waitingReply')
    expect(customerTicketStatus({ status: 'in_progress' })).toBe('waitingReply')
    expect(customerTicketStatus({ status: 'answered' })).toBe('answered')
    expect(customerTicketStatus({ status: 'resolved' })).toBe('closed')
  })

  it('sorts unread and waiting tickets before closed tickets', () => {
    const userId = 'acct-2'
    const closed = ticket('resolved', 0, '2026-12-06')
    const waiting = ticket('open', 0, '2026-12-05')
    const unread = ticket('answered', 1, '2026-12-04')
    const ordered = [closed, waiting, unread].sort((a, b) => compareCustomerTickets(userId, a, b))
    expect(ordered.map((item) => item.id)).toEqual([unread.id, waiting.id, closed.id])
  })
})
