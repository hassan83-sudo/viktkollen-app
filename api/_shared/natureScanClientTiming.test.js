import { afterEach, describe, expect, it, vi } from 'vitest'
import handler, { sanitizeClientTiming } from './natureScanClientTiming.js'
import { setSupabaseAuthVerifierForTests } from './verifySupabaseUser.js'

function response() {
  const res = { headers: {}, statusCode: 200, setHeader: vi.fn(), status: vi.fn((code) => { res.statusCode = code; return res }), end: vi.fn(() => res) }
  return res
}

describe('nature scan client timing (diagnostic only)', () => {
  afterEach(() => setSupabaseAuthVerifierForTests(null))

  it('keeps only known step names with millisecond numbers', () => {
    const clean = sanitizeClientTiming({
      attemptId: 'nature-12345678-abcd',
      marks: { scan_finished: 4100.4, reference_lookup_finished: 3200, name: 'Banana', latin: 'Musa', email: 'x@y.z', upload_started: -5, consent_token_ready: 'soon' },
    })
    expect(clean).toEqual({ attemptId: 'nature-12345678-abcd', marks: { reference_lookup_finished: 3200, scan_finished: 4100 } })
    expect(sanitizeClientTiming({ attemptId: 'bad id', marks: { scan_finished: 1 } })).toBeNull()
  })

  it('keeps only a known reference outcome code, never free text', () => {
    expect(sanitizeClientTiming({ attemptId: 'nature-12345678-abcd', marks: { scan_finished: 1 }, referenceOutcome: 'ambiguous_name' }))
      .toEqual({ attemptId: 'nature-12345678-abcd', marks: { scan_finished: 1 }, referenceOutcome: 'ambiguous_name' })
    expect(sanitizeClientTiming({ attemptId: 'nature-12345678-abcd', marks: { scan_finished: 1 }, referenceOutcome: 'Malus domestica' }))
      .toEqual({ attemptId: 'nature-12345678-abcd', marks: { scan_finished: 1 } })
  })

  it('requires a signed-in user and logs nothing but the clean timings', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {})
    const anonymous = response()
    await handler({ method: 'POST', headers: {}, body: {} }, anonymous)
    expect(anonymous.statusCode).toBe(401)

    setSupabaseAuthVerifierForTests(async () => ({ user: { id: 'user-1', email: 'secret@example.com' } }))
    const ok = response()
    await handler({ method: 'POST', headers: { authorization: 'Bearer token' }, body: { attemptId: 'nature-12345678-abcd', marks: { scan_finished: 10 } } }, ok)
    expect(ok.statusCode).toBe(204)
    const line = log.mock.calls.map((call) => call.join(' ')).find((text) => text.includes('[nature-scan-client] Timing'))
    expect(line).toContain('"scan_finished":10')
    expect(line).not.toContain('secret@example.com')
    expect(line).not.toContain('user-1')
    log.mockRestore()
  })
})
