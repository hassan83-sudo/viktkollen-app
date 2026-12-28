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
for (const [bname, type, dev] of [['webkit-iPhone13', webkit, devices['iPhone 13']], ['webkit-iPhoneSE', webkit, devices['iPhone SE']], ['chromium-390', chromium, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]]) {
  for (const entry of ['settings', 'home']) {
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
      await sleep(800)
      const m = await page.evaluate(async () => {
        const sleep = (ms) => new Promise(r => setTimeout(r, ms))
        const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom), Math.round(b.left), Math.round(b.right)] }
        const bar = document.querySelector('.plan-compare-checkout-bar'); const btn = bar?.querySelector('button'); const navEl = document.querySelector('nav[aria-label="Main navigation"]')
        const broken = []; for (let e = bar?.parentElement; e; e = e.parentElement) { const cs = getComputedStyle(e); if ((cs.transform !== 'none') || (cs.filter !== 'none') || (cs.contain && /paint|layout|strict|content/.test(cs.contain)) || /transform|filter/.test(cs.willChange)) broken.push((e.id || e.className || e.tagName).toString().slice(0, 40)) }
        const atOpen = { scrollY: Math.round(scrollY), bar: r(bar), btn: r(btn), btnText: btn?.textContent, nav: r(navEl), vh: innerHeight, gap: Math.round(navEl.getBoundingClientRect().top - bar.getBoundingClientRect().bottom), btnVisible: btn ? (btn.getBoundingClientRect().bottom <= innerHeight && btn.getBoundingClientRect().top >= 0) : false }
        window.scrollTo(0, 400); await sleep(300)
        const mid = r(bar)
        document.querySelectorAll('input[name="plan-tier"]')[3].click(); await sleep(200)
        const afterPick = btn?.textContent
        window.scrollTo(0, document.documentElement.scrollHeight + 5000); await sleep(400)
        const barTop = bar.getBoundingClientRect().top
        const sec = document.querySelector('.app-section.is-active')
        const kids = [...sec.querySelectorAll('.plan-compare-option-list, .plan-payment-mode, .plan-payment-mode-consent, .billing-country-disclosure, .more-hub-back-bottom, .plan-compare-cancel-link')]
        const lastContent = Math.max(...kids.map(k => k.getBoundingClientRect().bottom))
        return { atOpen, barAfterScroll: mid, afterPick, end: { barTop: Math.round(barTop), lastContentBottom: Math.round(lastContent), clear: lastContent <= barTop }, fixedBreakers: broken, overflowX: document.documentElement.scrollWidth - innerWidth }
      })
      out.push(`${bname} ${entry}: ${JSON.stringify(m)}`)
    } catch (e) { out.push(`${bname} ${entry}: ERROR ${String(e.message).slice(0, 160)}`) }
    await browser.close()
  }
}
console.log(out.join('\n'))
