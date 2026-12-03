import { SUMUP_PROVIDER } from './providers/sumup.js'
import { createServerSumUpInstrumentFingerprintReader } from './sumupRecurring.js'
import { createServerSumUpRenewalRpcCaller } from './sumupRenewalRun.js'

/**
 * Marks whether a stored SumUp instrument is present. The stored secret and
 * fingerprint stay in the RPC result and are discarded after the boolean.
 */
export async function withSumUpRenewalVerification(client, row) {
  if (!row) return row
  if (row.provider !== SUMUP_PROVIDER || !row.subscription_id) {
    return { ...row, sumup_renewal_verified: false }
  }
  try {
    const callRpc = createServerSumUpRenewalRpcCaller({ client })
    const readStored = createServerSumUpInstrumentFingerprintReader(callRpc)
    const stored = await readStored(row.subscription_id)
    return { ...row, sumup_renewal_verified: Boolean(stored) }
  } catch {
    return { ...row, sumup_renewal_verified: false }
  }
}
