// Simulated layout check for Home: signed-in customer, mocked server answers.
// Viewports are the visible page area (CSS px) for each device and browser mode.
import http from 'node:http'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium, devices } from 'playwright'

const [, , distDir, label] = process.argv
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' }
const server = http.createServer((req, res) => {
  let file = join(distDir, decodeURIComponent(req.url.split('?')[0]))
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(distDir, 'index.html')
  res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' })
  res.end(readFileSync(file))
})
await new Promise(r => server.listen(0, r))
const origin = `http://127.0.0.1:${server.address().port}`
const now = Math.floor(Date.now() / 1000)
const user = { id: '11111111-2222-4333-8444-555555555555', aud: 'authenticated', role: 'authenticated', email: 'c@example.test', app_metadata: {}, user_metadata: { age_confirmed_18: true, residence_country: 'FR', residence_region: '' } }
const session = { access_token: 'h.p.s', token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: 'r', user }
const json = b => ({ status: 200, contentType: 'application/json', body: JSON.stringify(b) })

// [name, width, height, dpr, ua, mode]
const iPhoneUA = devices['iPhone 13'].userAgent
const pixelUA = devices['Pixel 7'].userAgent
const galaxyUA = 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36'
const cases = [
  ['iPhone SE Safari (bars)', 375, 553, 2, iPhoneUA],
  ['iPhone SE installed', 375, 667, 2, iPhoneUA],
  ['iPhone 13/14 Safari (bars)', 390, 664, 3, iPhoneUA],
  ['iPhone 13/14 installed', 390, 844, 3, iPhoneUA],
  ['iPhone 15 Pro Max Safari (bars)', 430, 739, 3, iPhoneUA],
  ['Galaxy S8 Samsung Internet', 360, 620, 3, galaxyUA],
  ['Galaxy S23 Chrome', 360, 680, 3, galaxyUA],
  ['Galaxy A14 Chrome (small)', 384, 640, 2, galaxyUA],
  ['Pixel 7 Chrome', 412, 839, 2.6, pixelUA],
  ['Pixel 7 landscape', 839, 412, 2.6, pixelUA],
  ['Small 320x480', 320, 480, 2, iPhoneUA],
  ['iPad Safari', 820, 1106, 2, iPhoneUA],
  ['Desktop 1280x720', 1280, 720, 1, undefined],
]
const browser = await chromium.launch()
const out = []
for (const [name, width, height, dpr, ua] of cases) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, isMobile: width < 900, hasTouch: width < 900, userAgent: ua })
  await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), ['sb-fakeref-auth-token', JSON.stringify(session)])
  const page = await ctx.newPage()
  await page.route('**/*', async route => {
    const u = new URL(route.request().url())
    if (u.origin === origin) {
      if (u.pathname.startsWith('/api/')) {
        const op = u.pathname.split('/').pop()
        if (op === 'trial') return route.fulfill(json({ ok: true, trial: { used: true } }))
        if (op === 'subscription') return route.fulfill(json({ ok: true, accessGranted: true, subscription: { status: 'ACTIVE', plan_id: 'plan.basic' } }))
        if (op === 'capability') return route.fulfill(json({ ok: true, billing_admin: false }))
        return route.fulfill(json({ ok: true }))
      }
      return route.continue()
    }
    if (u.hostname === 'fakeref.supabase.co') {
      if (u.pathname.startsWith('/auth/v1/user')) return route.fulfill(json(user))
      if (u.pathname.startsWith('/auth/v1/')) return route.fulfill(json(session))
      return route.fulfill(json([]))
    }
    return route.abort()
  })
  await page.goto(origin + '/', { waitUntil: 'load' })
  await page.waitForSelector('.discover-scan-button', { timeout: 15000 }).catch(() => {})
  await page.waitForTimeout(800)
  const m = await page.evaluate(() => {
    const r = el => el ? el.getBoundingClientRect() : null
    const btn = document.querySelector('.discover-scan-button'); const nav = document.querySelector('.bottom-nav')
    const b = r(btn), n = r(nav)
    const navTop = n ? n.top : innerHeight
    const free = { top: 0, bottom: Math.min(navTop, innerHeight) }
    const visibleNow = b ? b.top >= 0 && b.bottom <= free.bottom : false
    const se = document.scrollingElement
    // scroll to the end and check the button can be brought fully above the nav
    se.scrollTop = se.scrollHeight
    const b2 = r(btn); const n2 = r(nav)
    const reachable = b2 ? b2.bottom <= (n2 ? n2.top : innerHeight) - 4 || (b2.top >= 0 && b2.bottom <= innerHeight && (!n2 || b2.bottom <= n2.top)) : false
    se.scrollTop = 0
    return { ok: !!btn, btnTop: b && Math.round(b.top), btnBottom: b && Math.round(b.bottom), navTop: Math.round(navTop), innerHeight, visibleNow, reachableByScroll: reachable, scrollable: se.scrollHeight > innerHeight + 1, hOverflow: se.scrollWidth > innerWidth + 1 }
  })
  await page.screenshot({ path: `/tmp/shot-${label}-${name.replace(/[^a-z0-9]+/gi, '_')}.png` })
  out.push({ name, w: width, h: height, ...m })
  await ctx.close()
}
await browser.close(); server.close()
console.log(JSON.stringify({ label, out }, null, 0))
