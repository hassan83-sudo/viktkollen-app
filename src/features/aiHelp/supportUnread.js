import { useEffect, useState } from 'react'
import { SUPPORT_READ_EVENT, SUPPORT_TICKETS_EVENT } from './supportEvents.js'
import { subscribeCustomerSupportTickets } from './supportTicketPoller.js'

export { CUSTOMER_SUPPORT_POLL_MS, SUPPORT_READ_EVENT, SUPPORT_TICKETS_EVENT } from './supportEvents.js'

export function supportReadKey(userId, ticketId) {
  return 'viktkollen.support.read.' + userId + '.' + ticketId
}

export function supportReplyCount(ticket) {
  return (ticket.thread || []).filter((item) => item.role === 'support').length
}

export function unreadSupportReplies(userId, ticket) {
  if (!userId || !ticket?.id) return 0
  let read = 0
  try { read = Number(localStorage.getItem(supportReadKey(userId, ticket.id))) || 0 } catch { /* keep unread if storage is blocked */ }
  return Math.max(0, supportReplyCount(ticket) - read)
}

export function totalUnreadSupportReplies(userId, tickets) {
  return (tickets || []).reduce((sum, ticket) => sum + unreadSupportReplies(userId, ticket), 0)
}

export function markSupportRead(userId, ticket) {
  if (!userId || !ticket?.id) return
  try { localStorage.setItem(supportReadKey(userId, ticket.id), String(supportReplyCount(ticket))) } catch { return }
  window.dispatchEvent(new Event(SUPPORT_READ_EVENT))
}

export function publishSupportTickets(tickets) {
  window.dispatchEvent(new CustomEvent(SUPPORT_TICKETS_EVENT, { detail: tickets || [] }))
}

/** Customer-facing status: waiting for a reply, answered, or closed. */
export function customerTicketStatus(ticket) {
  if (ticket?.status === 'resolved') return 'closed'
  if (ticket?.status === 'answered') return 'answered'
  return 'waitingReply'
}

export function compareCustomerTickets(userId, a, b) {
  const unreadA = unreadSupportReplies(userId, a) > 0 ? 0 : 1
  const unreadB = unreadSupportReplies(userId, b) > 0 ? 0 : 1
  if (unreadA !== unreadB) return unreadA - unreadB
  const rank = { waitingReply: 0, answered: 1, closed: 2 }
  const statusA = rank[customerTicketStatus(a)]
  const statusB = rank[customerTicketStatus(b)]
  if (statusA !== statusB) return statusA - statusB
  return String(b.created_at || '').localeCompare(String(a.created_at || ''))
}

export function useSupportUnreadCount(userId) {
  const [count, setCount] = useState(0)
  useEffect(() => {
    if (!userId) return undefined
    let active = true
    let tickets = []
    function recount() {
      if (!active) return
      setCount(totalUnreadSupportReplies(userId, tickets))
    }
    function onPublished(event) {
      if (Array.isArray(event.detail)) tickets = event.detail
      recount()
    }
    const unsubscribe = subscribeCustomerSupportTickets(userId, (payload) => {
      if (payload?.ok) tickets = payload.tickets || []
      recount()
    })
    window.addEventListener(SUPPORT_READ_EVENT, recount)
    window.addEventListener(SUPPORT_TICKETS_EVENT, onPublished)
    return () => {
      active = false
      unsubscribe()
      window.removeEventListener(SUPPORT_READ_EVENT, recount)
      window.removeEventListener(SUPPORT_TICKETS_EVENT, onPublished)
    }
  }, [userId])
  return userId ? count : 0
}
