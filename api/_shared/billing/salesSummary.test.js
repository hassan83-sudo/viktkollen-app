import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { handleSalesSummary, parseSalesSummaryQuery, readSalesSummary } from './salesSummary.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')

function responseStub() {
  return {
    body: null,
    headers: {},
    statusCode: 0,
    setHeader(name, value) { this.headers[name] = value },
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
  }
}

const admin = async () => ({ ok: true })

describe('försäljningssummering för admin', () => {
  it('tolkar period och datum och avvisar ogiltiga intervall', () => {
    const now = new Date('2026-12-07T10:00:00Z')
    expect(parseSalesSummaryQuery({}, now)).toEqual({ from: '2026-01-01', period: 'month', to: '2026-12-31' })
    expect(parseSalesSummaryQuery({ from: '2025-01-01', period: 'quarter', to: '2025-12-31' }, now)).toEqual({ from: '2025-01-01', period: 'quarter', to: '2025-12-31' })
    for (const query of [
      { from: '2026-02-30' },
      { from: '2026-12-31', to: '2026-01-01' },
      { period: 'week' },
      { from: '2010-01-01', to: '2026-01-01' },
      { from: "2026-01-01'; drop table x" },
    ]) expect(parseSalesSummaryQuery(query, now)).toBeNull()
  })

  it('kräver billing-admin och lämnar inget ut annars', async () => {
    let reads = 0
    const response = responseStub()
    await handleSalesSummary({ method: 'GET', query: {} }, response, {
      read: async () => { reads += 1; return { ok: true, summary: {} } },
      requireAdmin: async () => ({ error: { code: 'FORBIDDEN' }, ok: false, status: 403 }),
    })
    expect(response.statusCode).toBe(403)
    expect(response.body.summary).toBeUndefined()
    expect(reads).toBe(0)
  })

  it('tillåter bara GET och validerar frågan', async () => {
    const post = responseStub()
    await handleSalesSummary({ method: 'POST', query: {} }, post, { read: async () => ({ ok: true, summary: {} }), requireAdmin: admin })
    expect(post.statusCode).toBe(405)
    const bad = responseStub()
    await handleSalesSummary({ method: 'GET', query: { period: 'day' } }, bad, { read: async () => ({ ok: true, summary: {} }), requireAdmin: admin })
    expect(bad.statusCode).toBe(400)
  })

  it('returnerar summeringen för en behörig admin', async () => {
    const response = responseStub()
    const seen = []
    await handleSalesSummary({ method: 'GET', query: { from: '2026-01-01', period: 'year', to: '2026-12-31' } }, response, {
      read: async (input) => { seen.push(input); return { ok: true, summary: { totals: { payments: 2 } } } },
      requireAdmin: admin,
    })
    expect(response.statusCode).toBe(200)
    expect(response.body).toMatchObject({ ok: true, period: 'year', summary: { totals: { payments: 2 } } })
    expect(seen).toEqual([{ from: '2026-01-01', period: 'year', to: '2026-12-31' }])
  })

  it('anropar databasfunktionen i billing-schemat och stänger vid fel', async () => {
    const calls = []
    const client = { schema: (name) => ({ rpc: async (fn, args) => { calls.push([name, fn, args]); return { data: { rows: [] }, error: null } } }) }
    await expect(readSalesSummary({ client, from: '2026-01-01', period: 'month', to: '2026-12-31' })).resolves.toMatchObject({ ok: true })
    expect(calls).toEqual([['billing', 'admin_sales_summary', { p_from: '2026-01-01', p_period: 'month', p_to: '2026-12-31' }]])
    const failing = { schema: () => ({ rpc: async () => ({ data: null, error: { message: 'forbidden' } }) }) }
    await expect(readSalesSummary({ client: failing, from: '2026-01-01', period: 'month', to: '2026-12-31' })).resolves.toMatchObject({ ok: false, status: 503 })
  })

  it('når routen via den publika sökvägen', () => {
    const vercel = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'))
    const rewrite = vercel.rewrites.find((row) => row.source === '/api/billing/sales-summary')
    expect(rewrite?.destination).toBe('/api/billing/admin?__vk_route=sales_summary')
    expect(readFileSync(join(root, 'api/billing/admin/index.js'), 'utf8')).toMatch(/sales_summary/)
  })
})
