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
const out=[]
const browser = await webkit.launch()
for (const [W,H] of [[1440,900],[390,844]]) {
const ctx = await browser.newContext({ viewport: { width: W, height: H }, ignoreHTTPSErrors: true, locale: 'en-GB', ...(W<500?{isMobile:true,hasTouch:true,deviceScaleFactor:3}:{}) })
const page = await ctx.newPage()
const calls={}
page.on('request', r => { const u=new URL(r.url()); if (u.pathname.startsWith('/api/') && r.resourceType()==='fetch') calls[u.pathname+(u.search.includes('resource=admin')?'?admin':'')]=(calls[u.pathname]||0)+1 })
await page.route('http://127.0.0.1:54321/**', (route) => route.request().url().includes('/auth/v1/') ? json(route, route.request().url().includes('/auth/v1/user') ? user : session) : route.abort())
await page.route('**/api/billing/capability', (r) => json(r, { billing_admin: true }))
await page.route('**/api/**', (r) => (r.request().resourceType() !== 'fetch' || r.request().url().includes('/capability')) ? r.fallback() : r.fulfill({ status: 503, contentType: 'application/json', body: '{"ok":false}' }))
await page.addInitScript((s) => { localStorage.setItem('sb-127-auth-token', s) }, JSON.stringify(session))
await page.goto(base + '/')
await sleep(6000)
const nav = page.getByRole('navigation', { name: 'Main navigation' })
await nav.waitFor({timeout:30000}).catch(()=>{}); const links = await nav.getByRole('link').allTextContents().catch(()=>[])
out.push(`${W}: nav=${JSON.stringify(links)}`)
const set = nav.getByRole('link', { name: /Settings|Inställningar|Mer|More/ }).last()
await set.click({timeout:8000}).catch(e=>out.push('noSettings '+e.message.slice(0,60)))
await sleep(1500)
const btns = await page.locator('main button:visible').allTextContents()
out.push('hub buttons: '+JSON.stringify(btns.map(t=>t.trim().slice(0,22)).filter(t=>/Sett|Inst|Kont|Acc|Admin/i.test(t))))
for (const name of [/(Settings|Inställningar|Account)/i]) { const b=page.locator('main button:visible').filter({hasText:name}).last(); if (await b.count()) { out.push('click '+(await b.textContent()).trim().slice(0,30)); await b.click(); await sleep(2500) } }
const m = await page.evaluate(() => { const a=document.querySelector('.admin-panel'); if(!a) return {admin:false}; const chain=[]; let e=a; while(e&&e!==document.body){ const r=e.getBoundingClientRect(); chain.push((e.className&&typeof e.className==='string'?e.className.split(' ')[0]:e.tagName)+':'+Math.round(r.width)); e=e.parentElement } return {admin:true, width:Math.round(a.getBoundingClientRect().width), chain:chain.slice(0,8), ox: document.documentElement.scrollWidth-innerWidth } })
out.push(JSON.stringify(m))
out.push('api calls: '+JSON.stringify(calls))
await ctx.close()
}
await browser.close()
console.log(out.join('\n'))
