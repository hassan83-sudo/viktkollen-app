import { chromium, webkit, devices } from 'playwright'
import { buildPlanComparison } from '/vercel/viktkollen-app/src/services/billing/planComparison.js'
import { defaultPlanCatalog } from '/vercel/viktkollen-app/src/services/billing/planCatalog.js'
const base = 'https://127.0.0.1:5174'
const comparison = buildPlanComparison({ currentPlanId: 'plan.free', plans: defaultPlanCatalog.map((p) => ({ ...p, enabled_for_sale: p.price_minor > 0 })) })
const now = Math.floor(Date.now() / 1000)
const user = { app_metadata: { provider: 'email' }, aud: 'authenticated', created_at: '2026-01-01T00:00:00.000Z', email: 'shot@example.test', id: '00000000-0000-4000-8000-000000000002', role: 'authenticated', user_metadata: { age_confirmed_18: true, residence_country: 'SE' } }
const session = { access_token: 't', expires_at: now + 360000, expires_in: 360000, refresh_token: 'r', token_type: 'bearer', user }
const json = (route, body) => route.fulfill({ body: JSON.stringify(body), contentType: 'application/json', status: 200 })


const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const out = []
const NOW = new Date().toISOString()
const ticket = (id, category, status, lane, message) => ({ id, version: 1, category, status, created_at: NOW, updated_at: NOW, customer: { name: 'Testkund ' + id, maskedEmail: 't***@example.invalid' }, thread: [{ role: 'customer', message }] })
const supportPayload = { ok: true, waiting: { total: 3, paid: 2, free: 1 }, queues: { paid: { tickets: [ticket('A', 'billing', 'open', 'paid', 'Testärende om betalning'), ticket('B', 'request_more_scans', 'open', 'paid', 'Testbegäran om fler skanningar')] }, free: { tickets: [ticket('C', 'technical', 'in_progress', 'free', 'Testärende om appen')] } } }
const bugSummary = { affectedCount: 2, newCount: 1, recurringCount: 1, acknowledgedCount: 0, groups: [
  { fingerprint: 'resource-cam', feature: 'camera', errorType: 'resource', severity: 'medium', status: 'recurring', count: 3, affectedCount: 2, appVersion: 'test', latestAt: NOW },
  { fingerprint: 'startup-x', feature: 'app', errorType: 'startup', severity: 'low', status: 'new', count: 1, affectedCount: 1, appVersion: 'test', latestAt: NOW } ] }
const securityEvents = [{ type: 'QUOTA_BYPASS_ATTEMPT', event_count: 2, last_seen_at: NOW, feature: 'api' }, { type: 'API_RATE_LIMITED', event_count: 1, last_seen_at: NOW, feature: 'api' }]
const natureReports = [{ id: 'n1', features: ['other'], comment: 'Nature scan feedback\nAnswer: No, incorrect', status: 'open', review_outcome: 'unreviewed' }]
const MODE = process.argv[2] || 'admin'
const browser = await webkit.launch()
for (const [name, W, H, mobile] of [['desktop', 1440, 900, false], ['narrow', 1000, 800, false], ['mobile', 390, 844, true]]) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, ignoreHTTPSErrors: true, locale: 'en-GB', ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) })
  const page = await ctx.newPage()
  const calls = {}
  page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/') && r.resourceType() === 'fetch') { const k = u.pathname + (u.search.includes('admin') ? '?admin' : ''); calls[k] = (calls[k] || 0) + 1 } })
  await page.route('http://127.0.0.1:54321/**', (route) => route.request().url().includes('/auth/v1/') ? json(route, route.request().url().includes('/auth/v1/user') ? user : session) : route.abort())
  await page.route('**/api/**', (r) => {
    const req = r.request(); if (req.resourceType() !== 'fetch') return r.fallback()
    const u = new URL(req.url())
    if (u.pathname === '/api/billing/capability') return json(r, { billing_admin: MODE === 'admin' })
    if (MODE === 'admin' && u.pathname === '/api/support' && u.search.includes('admin')) return json(r, u.search.includes('history') ? { ok: true, tickets: [], total: 0 } : supportPayload)
    if (MODE === 'admin' && u.pathname === '/api/test-feedback') return json(r, { ok: true, reports: natureReports })
    if (MODE === 'admin' && u.pathname === '/api/bug-monitor') return json(r, { ok: true, summary: bugSummary, durable: true, storage: 'supabase' })
    if (MODE === 'admin' && u.pathname === '/api/security-center') return json(r, { ok: true, events: securityEvents })
    return r.fulfill({ status: 503, contentType: 'application/json', body: '{"ok":false}' })
  })
  await page.addInitScript((s) => { localStorage.setItem('sb-127-auth-token', s) }, JSON.stringify(session))
  await page.goto(base + '/')
  const nav = page.getByRole('navigation', { name: 'Main navigation' })
  await nav.waitFor({ timeout: 40000 })
  await sleep(3000)
  await nav.getByRole('link', { name: /Settings/ }).last().click()
  await sleep(1500)
  const folder = page.locator('main button:visible').filter({ hasText: /Account and app|App settings|Settings/i }).last()
  if (await folder.count()) await folder.click()
  await sleep(2500)
  const shell = await page.evaluate(() => Math.round(document.querySelector('.app-shell').getBoundingClientRect().width))
  if (MODE !== 'admin') { out.push(`${name} customer: shell=${shell} admin=${Boolean(await page.$(".admin-panel"))} calls=${JSON.stringify(calls)}`); await ctx.close(); continue }
  await page.locator('.admin-v2').waitFor({ timeout: 15000 })
  await page.getByText(/Hämtad /).waitFor({ timeout: 15000 })
  const m = await page.evaluate(() => {
    const a = document.querySelector('.admin-v2'), cols = [...document.querySelectorAll('.admin-v2__area')].map((e) => e.getBoundingClientRect())
    const sib = [...document.querySelectorAll('.panel:has(> .admin-v2) > :not(.admin-v2)')].map((e) => Math.round(e.getBoundingClientRect().width))
    return { admin: Math.round(a.getBoundingClientRect().width), columns: cols.length === 2 && Math.abs(cols[0].top - cols[1].top) < 2 ? 2 : 1, colW: cols.map((c) => Math.round(c.width)), siblings: [...new Set(sib)], ox: document.documentElement.scrollWidth - innerWidth }
  })
  // Bottom menu: scroll to the end and check the last control clears the menu.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await sleep(400)
  const cover = await page.evaluate(() => {
    const navTop = document.querySelector('nav[aria-label="Main navigation"]').getBoundingClientRect().top
    const btns = [...document.querySelectorAll('.admin-v2 button')]
    const last = btns[btns.length - 1].getBoundingClientRect()
    return Math.round(navTop - last.bottom)
  })
  const overviewCalls = JSON.stringify(calls)
  await page.locator('.admin-v2').screenshot({ path: `/tmp/shot-${name}.png` })
  await sleep(2500)
  const afterIdle = JSON.stringify(calls)
  // Security & Abuse
  await page.getByRole('button', { name: /Security & Abuse Monitoring/ }).click()
  await sleep(1200)
  const secOx = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  if (name !== 'narrow') await page.locator('.admin-v2__security').screenshot({ path: `/tmp/shot-security-${name}.png` })
  // Navigation to every area works on the first press
  await page.getByRole('button', { name: 'Tillbaka' }).click()
  const areas = ['Kundtjänst.', 'Request more scans.', 'Användare.', 'User Statistics.', 'Abonnemang & betalningar.', 'Försäljningsstatistik.', 'Tekniska fel.', 'Resursförbrukning.', 'Kamera & ljud.', 'Start & uppdatering.', 'AI-träffsäkerhet.', 'Payment Monitoring.', 'Automatiska larm.']
  const navOk = []
  for (const area of areas) {
    await page.locator('.admin-v2__nav').filter({ hasText: area.replace('.', '') }).first().click()
    await sleep(150)
    const t = await page.locator('.admin-v2__intro h2').textContent()
    navOk.push(t !== 'Adminpanel')
    await page.getByRole('button', { name: 'Tillbaka' }).click()
    if (area.startsWith('Kundtjänst') || area.startsWith('Request')) {}
    await sleep(100)
  }
  out.push(`${name}: ${JSON.stringify(m)} lastButtonAboveMenu=${cover} secOx=${secOx} nav=${navOk.filter(Boolean).length}/${areas.length} overviewCalls=${overviewCalls} afterIdleSame=${overviewCalls === afterIdle}`)
  await ctx.close()
}
await browser.close()
console.log(out.join('\n'))
