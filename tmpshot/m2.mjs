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
const [W,H,BOLD,ENTRY,SHOT]=[+process.argv[2],+process.argv[3],process.argv[4]==='bold',process.argv[5]||'home',process.argv[6]||'']
const browser = await webkit.launch()
const ctx = await browser.newContext({ ...devices['iPhone 13'], viewport: { width: W, height: H }, ignoreHTTPSErrors: true, locale: 'en-GB' })
const page = await ctx.newPage()
let calls=0
page.on('console',m=>{ if(/same key/.test(m.text())) out.push('DUPKEY') })
await page.route('http://127.0.0.1:54321/**', (route) => route.request().url().includes('/auth/v1/') ? json(route, route.request().url().includes('/auth/v1/user') ? user : session) : route.abort())
await page.route('**/api/billing/capability', (r) => json(r, { billing_admin: false }))
await page.route('**/api/billing/plans**', (r) => json(r, { ok: true, comparison, public_auto_renew_available: true }))
await page.route('**/api/billing/subscription**', (r) => json(r, { ok: true, accessGranted: false, subscription: null }))
await page.route('**/api/billing/quota**', (r) => json(r, { ok: true, quota: { remaining: 5 } }))
await page.route('**/api/billing/checkout**', (r) => { calls++; return r.abort() })
await page.addInitScript((s) => { localStorage.setItem('sb-127-auth-token', s) }, JSON.stringify(session))
if (BOLD) await page.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = 'body *{font-weight:800 !important}'; document.head.appendChild(st) }) })
await page.goto(base + '/')
const nav = page.getByRole('navigation', { name: 'Main navigation' })
await nav.getByRole('link', { name: 'Settings', exact: true }).waitFor({ timeout: 40000 })
if (ENTRY==='settings'){ await nav.getByRole('link', { name: 'Settings', exact: true }).click(); await page.getByRole('button', { name: /^Subscriptions?$/ }).first().click() }
else await page.getByRole('button', { name: /Choose a paid plan/ }).first().click()
await page.getByRole('radiogroup', { name: 'Choose a plan' }).waitFor({ timeout: 20000 })
await sleep(1000)
const sel = page.locator('.plan-compare-country select')
const codes = await sel.first().evaluate(s=>[...s.options].map(o=>o.value).filter(Boolean))
const res=[]
for (const cc of codes) {
  await sel.first().selectOption(cc); await sleep(250)
  let states=['']
  if (await sel.count()>1) { const rs=await sel.nth(1).evaluate(s=>[...s.options].map(o=>[o.value,o.text]).filter(o=>o[0])); const longest=rs.reduce((a,b)=>b[1].length>a[1].length?b:a); states=[...new Set(['US-CA',longest[0]].filter(c=>rs.some(r=>r[0]===c)))] ; if(!states.length) states=[rs[0][0]] }
  for (const rc of states) {
    if (rc) { await sel.nth(1).selectOption(rc); await sleep(250) }
    await page.getByRole('radio', { name: /Auto-renewal/ }).tap(); await sleep(400)
    const m = await page.evaluate(() => {
      const r=(q,i=0)=>document.querySelectorAll(q)[i]?.getBoundingClientRect()
      const nav=r('nav[aria-label="Main navigation"]').top
      const lab=r('.plan-compare-option-label'), radio=r('.plan-compare-option-label > input'), sc=r('.plan-compare-option-scans'), pr=r('.plan-compare-option-price')
      const rows=[...document.querySelectorAll('.plan-compare-option-label')].map(e=>Math.round(e.getBoundingClientRect().height))
      const tops=[...document.querySelectorAll('.plan-compare-option')].map(e=>e.getBoundingClientRect())
      const gaps=tops.slice(1).map((t,i)=>Math.round(t.top-tops[i].bottom))
      const s=[...document.querySelectorAll('.plan-compare-country > select')]
      return { cont: Math.round(nav-r('button.plan-compare-continue').bottom), info: Math.round(nav-r('.billing-country-disclosure strong').bottom),
        title: Math.round(r('.more-hub-view-heading h1').top), back: Math.round(r('.more-hub-view > .more-hub-back').top),
        rows:[...new Set(rows)].join('/'), gaps:[...new Set(gaps)].join('/'), layout: radio.left<sc.left && Math.abs(pr.right-(lab.right-14))<4 && Math.abs((pr.top+pr.bottom)/2-(sc.top+sc.bottom)/2)<4,
        sel: s.map(e=>Math.round(e.getBoundingClientRect().height)+(e.scrollWidth>e.clientWidth+1?'!':'')).join(','), selGap: s[1]?Math.round(s[1].getBoundingClientRect().top-s[0].getBoundingClientRect().bottom):'',
        pay: [...document.querySelectorAll('.plan-payment-mode-option')].map(e=>Math.round(e.getBoundingClientRect().height)).join(','),
        ox: document.documentElement.scrollWidth-innerWidth, plans: document.querySelectorAll('.plan-compare').length, conts: document.querySelectorAll('button.plan-compare-continue').length, sY: Math.round(scrollY), bc: [...new Set(['.plan-compare-country','.plan-compare-country > select','.plan-compare-option:not(.plan-compare-option--selected) .plan-compare-option-label','.plan-payment-mode-option:not(.plan-compare-option--selected)','.billing-country-disclosure'].map(q=>getComputedStyle(document.querySelector(q)).borderTopColor))].join(';'), bsel: [...new Set(['.plan-compare-option--selected .plan-compare-option-label','.plan-payment-mode-option.plan-compare-option--selected'].map(q=>getComputedStyle(document.querySelector(q)).borderTopColor))].join(';'), payLayout: (()=>{const o=[...document.querySelectorAll('.plan-payment-mode-option')].map(e=>e.getBoundingClientRect());const ri=document.querySelector('.plan-payment-mode-option input').getBoundingClientRect();const tx=document.querySelector('.plan-payment-mode-option strong').getBoundingClientRect();return o.length===2&&o[1].top>=o[0].bottom&&Math.round(o[0].width)===Math.round(o[1].width)&&ri.right<tx.left&&Math.abs((ri.top+ri.bottom)/2-(o[0].top+o[0].bottom)/2)<3})() }
    })
    res.push({cc:cc+(rc?'/'+rc:''),...m})
    if (SHOT && (cc+(rc?'/'+rc:''))===SHOT) await page.screenshot({path:'/tmp/shot-'+SHOT.replace('/','_')+'.png'})
  }
}
// click whole row on the far right of the 400 row
const pl=page.locator('.plan-payment-mode-option').first(); const pb=await pl.boundingBox(); await page.mouse.click(pb.x+pb.width-20,pb.y+pb.height/2); await sleep(200); out.push('payRowClick='+await pl.evaluate(e=>e.classList.contains('plan-compare-option--selected'))); const l=page.locator('.plan-compare-option-label').nth(2); const bb=await l.boundingBox(); await page.mouse.click(bb.x+bb.width-30,bb.y+bb.height/2); await sleep(200)
const sel400=await page.locator('.plan-compare-option').nth(2).evaluate(e=>e.classList.contains('plan-compare-option--selected'))
const consentAfterPlan=await page.locator('.plan-payment-mode-consent input').first().isChecked().catch(()=>null)
const f=(k)=>{const v=res.map(x=>x[k]);return [...new Set(v.map(String))].join('|')}
out.push(`${W}x${H}${BOLD?' bold':''} ${ENTRY} n=${res.length} contMin=${Math.min(...res.map(x=>x.cont))} infoMin=${Math.min(...res.map(x=>x.info))} title=${f('title')} back=${f('back')} rows=${f('rows')} gaps=${f('gaps')} layout=${f('layout')} sel=${f('sel')} selGap=${f('selGap')} pay=${f('pay')} payLayout=${f('payLayout')} bc=${f('bc')} bsel=${f('bsel')} ox=${f('ox')} plans=${f('plans')} conts=${f('conts')} sY=${f('sY')} rowClick=${sel400} consentAfterPlan=${consentAfterPlan} calls=${calls}`)
const worst=res.sort((a,b)=>a.info-b.info).slice(0,4).map(x=>`${x.cc}:${x.cont}/${x.info}`).join(' ')
out.push('  worst(cont/info): '+worst+'  best: '+res.slice(-1).map(x=>`${x.cc}:${x.cont}/${x.info}`))
await browser.close()
console.log(out.join('\n'))
