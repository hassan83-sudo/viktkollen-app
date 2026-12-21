import { useState } from 'react'

export default function SumUpSandboxCheckAdmin({ token }) {
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  if (import.meta.env.PROD && import.meta.env.VITE_VERCEL_ENV === 'production') return null

  async function check() {
    if (!token || loading) return
    setLoading(true)
    setResult(null)
    try {
      const response = await fetch('/api/billing/user?__vk_route=sumup_sandbox_check', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      })
      const data = await response.json().catch(() => ({}))
      setResult({
        status: response.status,
        code: data.code || data.error?.code || 'UNKNOWN',
        ok: response.ok && data.ok === true,
        merchantStatus: data.merchants_status,
        meStatus: data.me_status,
      })
    } catch {
      setResult({ status: null, code: 'NETWORK_ERROR', ok: false })
    } finally {
      setLoading(false)
    }
  }

  return <section aria-label="SumUp Sandbox-diagnostik">
    <h4>SumUp Sandbox (endast Preview)</h4>
    <button type="button" disabled={!token || loading} onClick={check}>
      {loading ? 'Kontrollerar…' : 'Kontrollera SumUp Sandbox'}
    </button>
    {result && <p role="status">
      {result.ok ? 'Godkänt' : 'Underkänt'} — HTTP {result.status ?? 'saknas'}, {result.code}
      {result.merchantStatus != null ? `, merchant HTTP ${result.merchantStatus}` : ''}
      {result.meStatus != null ? `, me HTTP ${result.meStatus}` : ''}
    </p>}
  </section>
}
