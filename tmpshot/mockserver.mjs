// Sandbox-only screenshot server: serves the built app and answers the API
// and Supabase auth calls with clearly fake test data. Never deployed.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
const dist = '/vercel/viktkollen-app/dist'
const now = Math.floor(Date.now() / 1000)
const NOW = new Date().toISOString()
const user = { app_metadata: { provider: 'email' }, aud: 'authenticated', created_at: '2026-01-01T00:00:00.000Z', email: 'admin@example.test', id: '00000000-0000-4000-8000-000000000002', role: 'authenticated', user_metadata: { age_confirmed_18: true, residence_country: 'SE' } }
const session = { access_token: 't', expires_at: now + 360000, expires_in: 360000, refresh_token: 'r', token_type: 'bearer', user }
const ticket = (id, category, status, message) => ({ id, version: 1, category, status, created_at: NOW, updated_at: NOW, customer: { name: 'Testkund ' + id, maskedEmail: 't***@example.invalid' }, thread: [{ role: 'customer', message }] })
const support = { ok: true, waiting: { total: 3, paid: 2, free: 1 }, queues: { paid: { tickets: [ticket('A', 'billing', 'open', 'Testärende om betalning'), ticket('B', 'request_more_scans', 'open', 'Testbegäran om fler skanningar')] }, free: { tickets: [ticket('C', 'technical', 'in_progress', 'Testärende om appen')] } } }
const bugs = { affectedCount: 2, newCount: 1, recurringCount: 1, acknowledgedCount: 0, groups: [
  { fingerprint: 'resource-cam', feature: 'camera', errorType: 'resource', severity: 'medium', status: 'recurring', count: 3, affectedCount: 2, appVersion: 'test', latestAt: NOW },
  { fingerprint: 'startup-x', feature: 'app', errorType: 'startup', severity: 'low', status: 'new', count: 1, affectedCount: 1, appVersion: 'test', latestAt: NOW }] }
const security = [{ type: 'QUOTA_BYPASS_ATTEMPT', event_count: 2, last_seen_at: NOW, feature: 'api' }, { type: 'API_RATE_LIMITED', event_count: 1, last_seen_at: NOW, feature: 'api' }]
const nature = [{ id: 'n1', features: ['other'], comment: 'Nature scan feedback\nAnswer: No, incorrect', status: 'open', review_outcome: 'unreviewed' }]
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.webp': 'image/webp' }
const send = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)) }
const inject = `<script>try{localStorage.setItem('sb-'+location.hostname.split('.')[0]+'-auth-token',${JSON.stringify(JSON.stringify(session))})}catch(e){}</script>`
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x')
  if (u.pathname.startsWith('/auth/v1/user')) return send(res, 200, user)
  if (u.pathname.startsWith('/auth/v1/')) return send(res, 200, session)
  if (u.pathname.startsWith('/rest/v1/') || u.pathname.startsWith('/functions/')) return send(res, 200, [])
  if (u.pathname === '/api/billing/capability') return send(res, 200, { billing_admin: true })
  if (u.pathname === '/api/support' && u.search.includes('admin')) return send(res, 200, u.search.includes('history') ? { ok: true, tickets: [], total: 0 } : support)
  if (u.pathname === '/api/test-feedback') return send(res, 200, { ok: true, reports: nature })
  if (u.pathname === '/api/bug-monitor') return send(res, 200, { ok: true, summary: bugs, durable: true, storage: 'supabase' })
  if (u.pathname === '/api/security-center') return send(res, 200, { ok: true, events: security })
  if (u.pathname.startsWith('/api/')) return send(res, 503, { ok: false })
  if (u.pathname === '/sw.js') { res.writeHead(404); return res.end() }
  let file = path.join(dist, decodeURIComponent(u.pathname))
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html')
  let body = fs.readFileSync(file)
  if (file.endsWith('index.html')) body = Buffer.from(String(body).replace('<head>', '<head>' + inject))
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' })
  res.end(body)
}).listen(3000, '0.0.0.0')
