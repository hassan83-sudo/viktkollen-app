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
for (const [bname, type, dev, bold, cc, rc] of [['402x644 SE', webkit, { ...devices['iPhone 13'], viewport: { width: 402, height: 644 } }, false, 'SE', ''], ['402x644 FR', webkit, { ...devices['iPhone 13'], viewport: { width: 402, height: 644 } }, false, 'FR', ''], ['402x644 US-CA', webkit, { ...devices['iPhone 13'], viewport: { width: 402, height: 644 } }, false, 'US', 'US-CA']]) {
  for (const entry of ['home']) {
    const browser = await type.launch()
    try {
      const ctx = await browser.newContext({ ...dev, ignoreHTTPSErrors: true, locale: 'en-GB' })
      const page = await ctx.newPage()
      await page.route('http://127.0.0.1:54321/**', (route) => route.request().url().includes('/auth/v1/') ? json(route, route.request().url().includes('/auth/v1/user') ? user : session) : route.abort())
      await page.route('**/api/billing/capability', (r) => json(r, { billing_admin: false }))
      await page.route('**/api/billing/plans**', (r) => json(r, { ok: true, comparison, public_auto_renew_available: true }))
      await page.route('**/api/billing/subscription**', (r) => json(r, { ok: true, accessGranted: false, subscription: null }))
      await page.route('**/api/billing/quota**', (r) => json(r, { ok: true, quota: { remaining: 5 } }))
      await page.addInitScript((s) => { localStorage.setItem('sb-127-auth-token', s) }, JSON.stringify(session))
      if (bold) await page.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = 'body *{font-weight:800 !important}'; document.head.appendChild(st) }) })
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
      await page.locator('.plan-compare-country select').first().selectOption(cc)
      if (rc) await page.locator('.plan-compare-country select').nth(1).selectOption(rc)
      await sleep(300)
      const auto = page.getByRole('radio', { name: /Auto-renewal/ })
      const y0 = await page.evaluate(() => Math.round(scrollY))
      await auto.tap(); await sleep(700)
      const m = await page.evaluate(() => {
        const h = (s) => [...document.querySelectorAll(s)].map(e => Math.round(e.getBoundingClientRect().height))
        const nav = Math.round(document.querySelector('nav[aria-label="Main navigation"]').getBoundingClientRect().top)
        const b = document.querySelector('button.plan-compare-continue').getBoundingClientRect()
        const lab = document.querySelector('.plan-compare-country > label')
        const consent = document.querySelector('.plan-payment-mode-consent')
        const top = (q) => { const e = document.querySelector(q); return e ? Math.round(e.getBoundingClientRect().top) : null }; const bot = (q) => { const e = document.querySelector(q); return e ? Math.round(e.getBoundingClientRect().bottom) : null }; return { country: h('.plan-compare-country'), stateRow: (() => { const l = document.querySelectorAll('.plan-compare-country > label')[1]; const sl = document.querySelectorAll('.plan-compare-country > select')[1]; return l && sl ? [Math.round(l.getBoundingClientRect().top), Math.round(sl.getBoundingClientRect().top)] : null })(), h1Top: top('.more-hub-view-heading h1'), backTop: top('.more-hub-view > .more-hub-back'), infoHeadBottom: bot('.plan-compare .billing-country-disclosure strong'), payTitleH: [...document.querySelectorAll('.plan-payment-mode-option strong')].map(e => Math.round(e.getBoundingClientRect().height)), summaryH: Math.round(document.querySelector('.plan-compare-summary').getBoundingClientRect().height), h1Bottom: bot('.more-hub-view-heading h1'), selectTop: top('.plan-compare-country > select'), currencyTop: top('.plan-compare-country-currency'), headingTop: top('.plan-compare-heading-row'), plansBottom: bot('.plan-compare-option-list'), consentBottom: bot('.plan-payment-mode-consent'), sY: Math.round(scrollY), nav, contBottom: Math.round(b.bottom), fits: b.bottom <= nav, short: Math.max(0, Math.round(b.bottom - nav)),
          h1Top: Math.round(document.querySelector('.more-hub-view-heading h1').getBoundingClientRect().top), back: h('.more-hub-view > .more-hub-back:first-child'), country: h('.plan-compare-country'), labelLines: Math.round(lab.getBoundingClientRect().height / parseFloat(getComputedStyle(lab).lineHeight || 18)),
          plan: h('.plan-compare-option').slice(0, 1), pay: h('.plan-payment-mode-option'), consentFont: getComputedStyle(consent).fontSize, consentH: Math.round(consent.getBoundingClientRect().height), ox: document.documentElement.scrollWidth - innerWidth }
      })
      m.autoTapDelta = m.sY - y0
      m.checkoutCalls = checkoutCalls
      out.push(`${bname} ${entry}: ${JSON.stringify(m)}`)
    } catch (e) { out.push(`${bname} ${entry}: ERROR ${String(e.message).slice(0, 160)}`) }
    await browser.close()
  }
}
console.log(out.join('\n'))
