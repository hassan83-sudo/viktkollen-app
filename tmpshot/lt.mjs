import { chromium, webkit, devices } from 'playwright'
import { buildPlanComparison } from '/vercel/viktkollen-app/src/services/billing/planComparison.js'
import { defaultPlanCatalog } from '/vercel/viktkollen-app/src/services/billing/planCatalog.js'
const base = 'https://127.0.0.1:5174'
const comparison = buildPlanComparison({ currentPlanId: 'plan.free', plans: defaultPlanCatalog.map((p) => ({ ...p, enabled_for_sale: p.price_minor > 0 })) })
const now = Math.floor(Date.now() / 1000)
const user = { app_metadata: { provider: 'email' }, aud: 'authenticated', created_at: '2026-01-01T00:00:00.000Z', email: 'shot@example.test', id: '00000000-0000-4000-8000-000000000002', role: 'authenticated', user_metadata: { age_confirmed_18: true, residence_country: 'SE' } }
const session = { access_token: 't', expires_at: now + 360000, expires_in: 360000, refresh_token: 'r', token_type: 'bearer', user }
const json = (route, body, status = 200) => route.fulfill({ body: JSON.stringify(body), contentType: 'application/json', status })
const json0 = (route, body) => route.fulfill({ body: JSON.stringify(body), contentType: 'application/json', status: 200 })


const out = []
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const [ENTRY, MODE] = [process.argv[2] || 'home', process.argv[3] || 'delay']
const DELAY = 4000
const browser = await webkit.launch()
const ctx = await browser.newContext({ ...devices['iPhone 13'], viewport: { width: 402, height: 810 }, ignoreHTTPSErrors: true, locale: 'en-GB' })
const page = await ctx.newPage()
page.on('console', m => { if (/same key/.test(m.text())) out.push('DUPKEY') })
let t0 = Date.now()
await page.route('http://127.0.0.1:54321/**', (route) => route.request().url().includes('/auth/v1/') ? json(route, route.request().url().includes('/auth/v1/user') ? user : session) : route.abort())
await page.route('**/api/billing/capability', (r) => json(r, { billing_admin: false }))
const slow = async (r, body) => { await sleep(DELAY); return MODE === 'fail' ? json(r, { ok: false }, 500) : json(r, body) }
await page.route('**/api/billing/plans**', (r) => slow(r, { ok: true, comparison, public_auto_renew_available: true }))
await page.route('**/api/billing/subscription**', (r) => slow(r, { ok: true, accessGranted: false, subscription: null }))
await page.route('**/api/billing/quota**', (r) => json(r, { ok: true, quota: { remaining: 5 } }))
await page.route('**/api/billing/usage**', (r) => json(r, { ok: true }))
await page.route('**/api/billing/checkout**', (r) => r.abort())
await page.addInitScript((s) => { localStorage.setItem('sb-127-auth-token', s) }, JSON.stringify(session))
// Record every frame: was Withdraw ever shown without the plans?
await page.addInitScript(() => {
  window.__frames = []
  const tick = () => {
    const vis = (q) => [...document.querySelectorAll(q)].some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 })
    if (document.querySelector('#abonnemang')) window.__frames.push({ w: vis('#abonnemang .contract-withdrawal, #abonnemang [id="contract-withdrawal"], #abonnemang h2, #abonnemang h3') && [...document.querySelectorAll('#abonnemang h2, #abonnemang h3')].some(h => /Withdraw/.test(h.textContent)), p: vis('input[name="plan-tier"]') || vis('.plan-compare-option'), l: vis('.subscriptions-loading'), b: [...document.querySelectorAll('.more-hub-back')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 }).length, u: vis('.plan-compare [role="status"]') })
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
})
await page.goto(base + '/')
const nav = page.getByRole('navigation', { name: 'Main navigation' })
await nav.getByRole('link', { name: 'Settings', exact: true }).waitFor({ timeout: 40000 })
if (ENTRY === 'settings') { await nav.getByRole('link', { name: 'Settings', exact: true }).click(); await page.getByRole('button', { name: /^Subscriptions?$/ }).first().click() }
else await page.getByRole('button', { name: /Choose a paid plan/ }).first().click()
await sleep(DELAY + 3000)
const frames = await page.evaluate(() => window.__frames)
const half = frames.filter((f) => f.w && !f.p).length
const loading = frames.filter((f) => f.l).length
const twoBacksWhileLoading = frames.filter((f) => !f.p && f.b > 1).length
const last = frames[frames.length - 1] || {}
out.push(`${ENTRY} ${MODE}: frames=${frames.length} halfView(Withdraw without plans)=${half} loadingLineFrames=${loading} twoBacksWithoutPlans=${twoBacksWhileLoading} end: plans=${last.p} withdraw=${last.w} loading=${last.l} backs=${last.b} unavailableMsg=${last.u}`)
await browser.close()
console.log(out.join('\n'))
