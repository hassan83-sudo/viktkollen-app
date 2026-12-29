// Sandbox-only probe: counts automatic AI Coach requests (POST /api/ai with
// action daily-coach / proactive-coach) on Home, then while opening and
// closing AI Coach. Fake session and fake API answers only.
import { webkit } from 'playwright'
const base = process.env.BASE || 'https://127.0.0.1:5174'
const now = Math.floor(Date.now() / 1000)
const user = { app_metadata: { provider: 'email' }, aud: 'authenticated', created_at: '2026-01-01T00:00:00.000Z', email: 'probe@example.test', id: '00000000-0000-4000-8000-000000000004', role: 'authenticated', user_metadata: { age_confirmed_18: true, residence_country: 'SE' } }
const session = { access_token: 't', expires_at: now + 360000, expires_in: 360000, refresh_token: 'r', token_type: 'bearer', user }
const json = (route, body, status = 200) => route.fulfill({ body: JSON.stringify(body), contentType: 'application/json', status })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const out = []
const browser = await webkit.launch()
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true, locale: 'en-GB', isMobile: true, hasTouch: true })
const page = await ctx.newPage()
const actions = []
await page.route('http://127.0.0.1:54321/**', (route) => route.request().url().includes('/auth/v1/') ? json(route, route.request().url().includes('/auth/v1/user') ? user : session) : json(route, []))
await page.route('**/api/**', (r) => {
  const req = r.request(); if (req.resourceType() !== 'fetch' && req.resourceType() !== 'xhr') return r.fallback()
  const p = new URL(req.url()).pathname
  if (p === '/api/ai' && req.method() === 'POST') { let a = 'unknown'; try { a = JSON.parse(req.postData() || '{}').action || 'unknown' } catch {} actions.push(a); return json(r, { source: 'mock', summary: 'Testsvar', insights: { cards: [] } }) }
  if (p === '/api/billing/capability') return json(r, { billing_admin: false })
  return json(r, { ok: false }, 503)
})
await page.addInitScript((s) => { localStorage.setItem('sb-127-auth-token', s) }, JSON.stringify(session))
const count = () => ({ daily: actions.filter((a) => a === 'daily-coach').length, proactive: actions.filter((a) => a === 'proactive-coach').length, other: actions.filter((a) => a !== 'daily-coach' && a !== 'proactive-coach').length })
await page.goto(base + '/')
await sleep(25000)
out.push('home 25s: ' + JSON.stringify(count()))
const nav = page.getByRole('navigation', { name: 'Main navigation' })
await nav.getByRole('link', { name: /Settings/ }).last().click({ timeout: 8000 }).catch((e) => out.push('no settings ' + e.message.slice(0, 60)))
await sleep(2000)
out.push('settings hub: ' + JSON.stringify(count()))
for (let round = 1; round <= 3; round += 1) {
  const coach = page.locator('main button:visible').filter({ hasText: /^AI Coach/ }).first()
  if (!(await coach.count())) { out.push('no AI Coach button'); break }
  await coach.click(); await sleep(3000)
  out.push(`open #${round}: ` + JSON.stringify(count()) + ' coachVisible=' + (await page.locator('#ai-coach').count()))
  const back = page.getByRole('button', { name: /Back/ }).first()
  await back.click().catch(() => {}); await sleep(1500)
  out.push(`closed #${round}: ` + JSON.stringify(count()))
}
await browser.close()
console.log(out.join('\n'))
