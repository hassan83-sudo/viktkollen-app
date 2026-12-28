import { chromium, webkit, devices } from 'playwright'
import { buildPlanComparison } from '/vercel/viktkollen-app/src/services/billing/planComparison.js'
import { defaultPlanCatalog } from '/vercel/viktkollen-app/src/services/billing/planCatalog.js'
const base = 'https://127.0.0.1:5174'
const comparison = buildPlanComparison({ currentPlanId: 'plan.free', plans: defaultPlanCatalog.map((p) => ({ ...p, enabled_for_sale: p.price_minor > 0 })) })
const now = Math.floor(Date.now() / 1000)
const user = { app_metadata: { provider: 'email' }, aud: 'authenticated', created_at: '2026-01-01T00:00:00.000Z', email: 'shot@example.test', id: '00000000-0000-4000-8000-000000000002', role: 'authenticated', user_metadata: { age_confirmed_18: true, residence_country: 'SE' } }
const session = { access_token: 't', expires_at: now + 360000, expires_in: 360000, refresh_token: 'r', token_type: 'bearer', user }
const json = (route, body) => route.fulfill({ body: JSON.stringify(body), contentType: 'application/json', status: 200 })
const out = []
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
for (const [bname, type, dev] of [['webkit-402x644', webkit, { ...devices['iPhone 13'], viewport: { width: 402, height: 644 } }]]) {
  for (const entry of ['home', 'settings']) {
    const browser = await type.launch()
    try {
      const ctx = await browser.newContext({ ...dev, ignoreHTTPSErrors: true, locale: 'en-GB' })
      const page = await ctx.newPage()
      const errors = []
      page.on('console', (msg) => { if (msg.type() === 'error' || msg.type() === 'warning') errors.push(msg.text().slice(0, 160)) })
      page.on('pageerror', (e) => errors.push('PAGEERROR ' + String(e.message).slice(0, 160)))
      await page.route('http://127.0.0.1:54321/**', (route) => route.request().url().includes('/auth/v1/') ? json(route, route.request().url().includes('/auth/v1/user') ? user : session) : route.abort())
      await page.route('**/api/billing/capability', (r) => json(r, { billing_admin: false }))
      await page.route('**/api/billing/plans**', (r) => json(r, { ok: true, comparison, public_auto_renew_available: true }))
      await page.route('**/api/billing/subscription**', (r) => json(r, { ok: true, accessGranted: false, subscription: null }))
      await page.route('**/api/billing/quota**', (r) => json(r, { ok: true, quota: { remaining: 5 } }))
      await page.addInitScript((s) => { localStorage.setItem('sb-127-auth-token', s) }, JSON.stringify(session))
      await page.goto(base + '/')
      const nav = page.getByRole('navigation', { name: 'Main navigation' })
      await nav.getByRole('link', { name: 'Settings', exact: true }).waitFor({ timeout: 40000 })
      if (entry === 'settings') {
        await nav.getByRole('link', { name: 'Settings', exact: true }).click()
        await page.getByRole('button', { name: /^Subscriptions?$/ }).first().click()
      } else {
        const b = page.getByRole('button', { name: /Choose a paid plan/ }).first()
        if (!(await b.count())) { out.push(`${bname} ${entry}: no "Choose a paid plan" entry on Home`); await browser.close(); continue }
        await b.click()
      }
      await page.getByRole('radiogroup', { name: 'Choose a plan' }).waitFor({ timeout: 20000 })
      let checkoutCalls = 0
      await page.route('**/api/billing/checkout**', (r) => { checkoutCalls += 1; return r.abort() })
      await sleep(1200)
      const top = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().top) : null }, sel)
      const count = () => page.evaluate(() => ({ pc: document.querySelectorAll('.plan-compare').length, country: document.querySelectorAll('.plan-compare-country').length, cont: [...document.querySelectorAll('button')].filter(b => /^Continue with/.test(b.textContent.trim())).length, abon: document.querySelectorAll('#abonnemang').length, view: document.querySelectorAll('.more-hub-view').length }))
      const hideShow = () => page.evaluate(async () => {
        const set = (v) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => v === 'hidden' }) }
        set('hidden'); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('pagehide')); window.dispatchEvent(new Event('blur'))
        await new Promise(r => setTimeout(r, 300))
        set('visible'); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); window.dispatchEvent(new Event('focus'))
        await new Promise(r => setTimeout(r, 900))
      })
      const m = { steps: [] }
      m.steps.push(['open', await count()])
      await page.locator('.plan-compare-country select').first().selectOption('US'); await page.locator('.plan-compare-country select').nth(1).selectOption('US-CA')
      m.steps.push(['US', await count()])
      for (let i = 0; i < 3; i++) { await hideShow(); m.steps.push(['hide/show ' + i, await count()]) }
      // second tab in front and back (real WebKit visibility change)
      const other = await ctx.newPage(); await other.goto('about:blank'); await sleep(500); await page.bringToFront(); await sleep(1200)
      m.steps.push(['other tab', await count()])
      const req = page.getByRole('button', { name: /Request more scans/ })
      if (await req.count()) { await req.first().tap(); await sleep(800); m.steps.push(['request more scans', await count()]); await page.keyboard.press('Escape').catch(() => {}); await sleep(400) }
      await page.locator('.plan-compare-country select').first().selectOption('SE'); await sleep(300)
      await hideShow(); m.steps.push(['SE + hide/show', await count()])
      // Back and in again
      await page.locator('.more-hub-view > .more-hub-back').first().click().catch(() => {}); await sleep(600)
      m.steps.push(['after Back', await count()])
      m.errors = [...new Set(errors)].slice(0, 12)
      m.checkoutCalls = checkoutCalls
      out.push(`${bname} ${entry}: ${JSON.stringify(m)}`)
    } catch (e) { out.push(`${bname} ${entry}: ERROR ${String(e.message).slice(0, 160)}`) }
    await browser.close()
  }
}
console.log(out.join('\n'))
