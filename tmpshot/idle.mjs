// Sandbox-only probe: opens the admin overview against the vite dev server
// with fake data and records every request made while the page is idle,
// including a stack for fetch/XHR, to identify background calls.
import { webkit } from 'playwright'
const base = 'https://127.0.0.1:5174'
const now = Math.floor(Date.now() / 1000)
const NOW = new Date().toISOString()
const user = { app_metadata: { provider: 'email' }, aud: 'authenticated', created_at: '2026-01-01T00:00:00.000Z', email: 'probe@example.test', id: '00000000-0000-4000-8000-000000000003', role: 'authenticated', user_metadata: { age_confirmed_18: true, residence_country: 'SE' } }
const session = { access_token: 't', expires_at: now + 360000, expires_in: 360000, refresh_token: 'r', token_type: 'bearer', user }
const json = (route, body, status = 200) => route.fulfill({ body: JSON.stringify(body), contentType: 'application/json', status })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const IDLE = Number(process.env.IDLE || 70000)
const out = []
const browser = await webkit.launch()
for (const [W, H] of [[390, 844], [1440, 900]]) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, ignoreHTTPSErrors: true, locale: 'en-GB', ...(W < 500 ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) })
  const page = await ctx.newPage()
  let phase = 'load'
  const seen = []
  page.on('request', (r) => { if (phase !== 'idle') return; const u = new URL(r.url()); if (u.pathname.startsWith('/src/') || u.pathname.startsWith('/node_modules/') || u.pathname.startsWith('/@')) return; seen.push(`${r.resourceType()} ${r.method()} ${u.host === '127.0.0.1:5174' ? '' : u.host}${u.pathname}${u.search ? '?' + [...u.searchParams.keys()].join('&') : ''}`) })
  await page.addInitScript(() => {
    window.__calls = []
    const rec = (kind, url) => { if (window.__idle) window.__calls.push({ kind, url: String(url).replace(location.origin, ''), at: Math.round(performance.now()), stack: (new Error().stack || '').split('\n').filter((l) => l.includes('/src/') && !l.includes('idleProbe')).slice(0, 6).map((l) => l.replace(/https?:\/\/[^/]+/, '').replace(/\?[^:]*/, '')) }) }
    const f = window.fetch; window.fetch = function (input, init) { rec('fetch', typeof input === 'string' ? input : input?.url); return f.apply(this, arguments) }
    const o = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, url) { rec('xhr', url); return o.apply(this, arguments) }
  })
  await page.route('http://127.0.0.1:54321/**', (route) => route.request().url().includes('/auth/v1/') ? json(route, route.request().url().includes('/auth/v1/user') ? user : session) : json(route, []))
  await page.route('**/api/**', (r) => {
    const req = r.request(); if (req.resourceType() !== 'fetch' && req.resourceType() !== 'xhr') return r.fallback()
    const p = new URL(req.url()).pathname
    if (p === '/api/billing/capability') return json(r, { billing_admin: true })
    if (p === '/api/bug-monitor') return json(r, { ok: true, summary: { affectedCount: 0, newCount: 0, recurringCount: 0, groups: [] } })
    if (p === '/api/security-center') return json(r, { ok: true, events: [] })
    if (p === '/api/test-feedback') return json(r, { ok: true, reports: [] })
    if (p === '/api/support') return json(r, { ok: true, waiting: { total: 0, paid: 0, free: 0 }, queues: { paid: { tickets: [] }, free: { tickets: [] } }, tickets: [], total: 0 })
    return json(r, { ok: false }, 503)
  })
  await page.addInitScript((s) => { localStorage.setItem('sb-127-auth-token', s) }, JSON.stringify(session))
  await page.goto(base + '/')
  await sleep(6000)
  const nav = page.getByRole('navigation', { name: 'Main navigation' })
  await nav.getByRole('link', { name: /Settings/ }).last().click({ timeout: 8000 }).catch(() => {})
  await sleep(1500)
  const b = page.locator('main button:visible').filter({ hasText: /(Settings|Account)/i }).last()
  if (await b.count()) { await b.click(); await sleep(3000) }
  const admin = await page.locator('.admin-v2').count()
  phase = 'idle'; await page.evaluate(() => { window.__idle = true })
  await sleep(IDLE)
  const calls = await page.evaluate(() => window.__calls)
  out.push(`== ${W}px admin=${admin} idle=${IDLE / 1000}s requests=${seen.length}`)
  const counts = {}; seen.forEach((s) => { counts[s] = (counts[s] || 0) + 1 }); Object.entries(counts).forEach(([k, v]) => out.push(`  ${v}x ${k}`))
  const byUrl = {}; calls.forEach((c) => { const k = c.kind + ' ' + c.url.split('?')[0]; if (!byUrl[k]) byUrl[k] = { n: 0, at: [], stack: c.stack }; byUrl[k].n++; byUrl[k].at.push(Math.round(c.at / 1000)) })
  Object.entries(byUrl).forEach(([k, v]) => { out.push(`  CALL ${v.n}x ${k} at ${v.at.join(',')}s`); v.stack.forEach((l) => out.push('     ' + l.trim())) })
  await ctx.close()
}
await browser.close()
console.log(out.join('\n'))
