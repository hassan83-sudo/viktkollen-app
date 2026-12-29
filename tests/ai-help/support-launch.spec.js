import { expect, test } from '@playwright/test'
import { openApp, goToSection, horizontalOverflow } from '../a11y/support/app.js'

async function openHelp(page) {
  await openApp(page)
  await goToSection(page, 'Mer', 'more')
  await page.locator('#app-section-more').getByRole('button', { name: /Account and app/ }).click()
  const panel = page.getByRole('region', { name: 'AI Help', exact: true })
  await panel.getByRole('button', { name: 'Open AI Help' }).click()
  return panel
}

// The offline session cannot pass Supabase auth, so the reply is mocked.
// The button is the real handoff the panel shows only when handoff is true.
function handoffReply(answer) {
  return (route) => route.fulfill({
    json: {
      answer,
      featureIds: ['settings.plan'],
      handoff: true,
      ok: true,
      source: 'verified-customer',
      status: 'answered',
    },
  })
}

async function openSupportThroughHandoff(help, { handoff, placeholder, question, region, send }) {
  await expect(help.getByRole('region', { name: region })).toHaveCount(0)
  await help.getByRole('textbox', { name: placeholder }).fill(question)
  await help.getByRole('button', { name: send, exact: true }).click()
  await help.getByRole('button', { name: handoff }).click()
  return help.getByRole('region', { name: region })
}

test('free accounts get AI help and no human support submission form', async ({ page }) => {
  await page.route('**/api/ai-help', handoffReply('If the fault is still visible, you can continue with human support.'))
  await page.route('**/api/support', (route) => route.fulfill({ json: { ok: true, eligible: false, tickets: [] } }))
  const help = await openHelp(page)
  const support = await openSupportThroughHandoff(help, {
    handoff: 'Continue with human support',
    placeholder: 'Ask about InfoOnTheGo',
    question: 'The payment is not working',
    region: 'Customer support',
    send: 'Send',
  })
  await support.getByRole('button', { name: 'Check support access' }).click()
  // Requests sit in My messages, closed by default.
  await support.getByText('My messages', { exact: true }).click()
  await expect(support.getByText('No requests here.')).toBeVisible()
  await expect(support.getByRole('combobox')).toHaveCount(0)
  await expect(support.getByRole('button', { name: /Send message/ })).toBeVisible()
  await expect(help.getByRole('textbox', { name: 'Ask about InfoOnTheGo' })).toBeVisible()
})

test('a paid request enters the admin queue, can be prioritized and receives a human reply', async ({ page }) => {
  let tickets = []
  // Both admin panels mount together. Keep Security Center's independent
  // polling endpoint inside this offline fixture instead of Vite's HTML fallback.
  await page.route('**/api/security-center', (route) => route.fulfill({ json: { ok: true, events: [] } }))
  await page.route('**/api/billing/capability', (route) => route.fulfill({ json: { ok: true, billing_admin: true } }))
  await page.route('**/api/ai-help', handoffReply('If the fault is still visible, you can continue with human support.'))
  await page.route('**/api/support**', async (route) => {
    const admin = route.request().url().includes('resource=admin')
    const command = route.request().method() === 'POST' ? route.request().postDataJSON() : null
    if (command?.action === 'create') {
      expect(command).not.toHaveProperty('user_id')
      tickets = [{ id: '10000000-0000-4000-8000-000000000001', category: command.category, priority: 'high', status: 'open', version: 1, notification_pending: true, created_at: '2026-10-17T12:00:00Z', thread: [{ role: 'customer', message: command.message }] }]
    } else if (command?.action === 'update') {
      tickets[0] = { ...tickets[0], priority: command.priority, status: command.status, version: 2, notification_pending: false }
    } else if (command?.action === 'reply') {
      tickets[0] = { ...tickets[0], thread: [...tickets[0].thread, { role: admin ? 'support' : 'customer', message: command.message }], version: 3, status: 'answered', notification_pending: false }
    }
    await route.fulfill({ json: command ? { ok: true, ticket: tickets[0] } : { ok: true, eligible: true, pendingCount: tickets.filter((t) => t.notification_pending).length, tickets } })
  })
  const help = await openHelp(page)
  // The Security Center now lives in the admin System status tab
  // (BugMonitorAdminEntry), not beside the support queue; its polling stays
  // mocked above so nothing reaches the network if it mounts.
  await expect(page.getByRole('region', { name: 'Säkerhetscentral' })).toHaveCount(0)
  const support = await openSupportThroughHandoff(help, {
    handoff: 'Continue with human support',
    placeholder: 'Ask about InfoOnTheGo',
    question: 'The payment is not working',
    region: 'Customer support',
    send: 'Send',
  })
  await support.getByRole('button', { name: 'Check support access' }).click()
  await expect(support.getByRole('combobox')).toHaveCount(0)
  await support.getByRole('textbox', { name: 'Write your message' }).fill('I need help with a payment question.')
  await support.getByRole('button', { name: /Send message/ }).click()
  await expect(support.getByText('Message sent')).toBeVisible()
  // Adminpanel V2 (Sprint 3, admin only, Swedish): the Kundtjänst row opens
  // the queue view, and "Alla köverktyg" opens the shared support panel in
  // admin mode with priority, status and reply.
  const adminPanel = page.getByRole('region', { name: 'Adminpanel' })
  await adminPanel.getByRole('navigation', { name: 'Kundtjänst' }).getByRole('button', { name: /^Kundtjänst\./ }).click()
  await adminPanel.getByRole('button', { name: 'Alla köverktyg ›' }).click()
  const queue = adminPanel.getByRole('region', { name: 'Support tickets', exact: true })
  // The admin queue opens directly (no access check step in admin mode).
  await queue.getByRole('button', { name: 'Refresh tickets' }).click()
  await expect(queue.getByText('New support requests: 1')).toBeVisible()
  await queue.getByRole('combobox', { name: 'Priority' }).selectOption('normal')
  await queue.getByRole('combobox', { name: 'Status' }).selectOption('in_progress')
  await queue.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(queue.getByText('New support requests: 0')).toBeVisible()
  await queue.getByRole('textbox', { name: 'Message' }).fill('We will help you with the payment question here.')
  await queue.getByRole('button', { name: 'Reply', exact: true }).click()
  await expect(queue.getByText('We will help you with the payment question here.', { exact: false })).toBeVisible()
  await support.getByText('My messages', { exact: true }).click()
  await support.getByRole('button', { name: /Replied/ }).click()
  await support.locator('.support-ticket-card summary').click()
  await expect(support.getByText('We will help you with the payment question here.', { exact: false })).toBeVisible({ timeout: 15000 })
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1)
})

test('english help opens human support through the same handoff', async ({ page }) => {
  await page.route('**/api/ai-help', handoffReply('If the fault is still visible, you can continue with human support.'))
  await page.route('**/api/support', (route) => route.fulfill({ json: { ok: true, eligible: false, tickets: [] } }))
  const help = await openHelp(page)
  await expect(help).toHaveAttribute('lang', 'en')
  const support = await openSupportThroughHandoff(help, {
    handoff: 'Continue with human support',
    placeholder: 'Ask about InfoOnTheGo',
    question: 'The payment is not working',
    region: 'Customer support',
    send: 'Send',
  })
  await support.getByRole('button', { name: 'Check support access' }).click()
  await support.getByText('My messages', { exact: true }).click()
  await expect(support.getByText('No requests here.')).toBeVisible()
  await expect(support.getByRole('combobox')).toHaveCount(0)
  await expect(support.getByRole('button', { name: /Send message/ })).toBeVisible()
  await expect(help.getByRole('textbox', { name: 'Ask about InfoOnTheGo' })).toBeVisible()
})

test('explicit scanner navigation uses the real app intent; AI Help itself never requests the camera', async ({ page }) => {
  // API response is mocked; the browser still exercises the actual App/More/Nutrition navigation.
  // The food scanner starts its live camera by itself once it is on screen (existing product
  // behaviour, also on manual navigation). AI Help must not ask for the camera before that.
  await page.route('**/api/ai-help', (route) => route.fulfill({ json: { ok: true, status: 'answered', source: 'local', answer: 'Opening the food scanner.', featureIds: ['more.nutrition'], tool: { name: 'open-section', sectionId: 'nutrition', targetId: 'nutrition-scanner-v2' } } }))
  await page.addInitScript(() => {
    window.__cameraCallsBeforeScanner = 0
    if (navigator.mediaDevices) {
      navigator.mediaDevices.getUserMedia = async () => {
        if (!document.querySelector('#nutrition-scanner-v2')) window.__cameraCallsBeforeScanner++
        throw new Error('Camera is not available in this test')
      }
    }
  })
  const help = await openHelp(page)
  await help.getByRole('textbox', { name: 'Ask about InfoOnTheGo' }).fill('Take me to the food scanner')
  await help.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.locator('#nutrition-scanner-v2')).toBeVisible()
  expect(await page.evaluate(() => window.__cameraCallsBeforeScanner)).toBe(0)
})

// The app runs in English only (#246): the language picker is hidden, so the
// help panel is checked in English. The other languages' texts stay covered
// by the unit tests on the translation resources.
test('the help panel follows the app language (English only for now)', async ({ page }) => {
  const sentLanguages = []
  await page.route('**/api/ai-help', async (route) => {
    const body = route.request().postDataJSON()
    sentLanguages.push(body.language)
    await route.fulfill({ json: { ok: true, status: 'answered', answer: 'Verified test reply.', featureIds: ['settings.language'] } })
  })
  const help = await openHelp(page)
  await expect(page.locator('.profile-settings-panel select')).toHaveCount(0)
  await expect(help).toHaveAttribute('lang', 'en')
  await expect(help).toHaveAttribute('dir', 'ltr')
  await help.getByRole('textbox', { name: 'Ask about InfoOnTheGo' }).fill('InfoOnTheGo?')
  await help.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(help.getByRole('button', { name: 'Send', exact: true })).toBeDisabled()
  await expect(help.getByRole('log')).toContainText('Verified test reply.')
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1)
  expect(sentLanguages).toEqual(['en'])
})
