import { useCallback, useEffect, useState } from 'react'
import { fetchBillingOverview } from '../../services/billing/billingOverviewClient.js'
import { renewsAutomatically } from '../../services/billing/subscriptionPageModel.js'
import BillingOverview from './BillingOverview.jsx'
import CancelSubscriptionSelfService from './CancelSubscriptionSelfService.jsx'
import PlanComparison from './PlanComparison.jsx'

/**
 * #236: abonnemangssidan. Översikten hämtas en gång och styr både om
 * nedgradering erbjuds (förnyas automatiskt) och om uppsägningen visas.
 * Gratis och engångsköp utan förnyelse har ingen nästa debitering och ser
 * därför ingen uppsägning.
 */

export default function SubscriptionPage({ authLoading = false, isAuthenticated = false, readOverview = fetchBillingOverview }) {
  const [overview, setOverview] = useState(undefined)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (authLoading || !isAuthenticated) return undefined
    let cancelled = false
    Promise.resolve()
      .then(() => readOverview())
      .then((value) => { if (!cancelled) setOverview(value || null) })
      .catch(() => { if (!cancelled) setOverview(null) })
    return () => { cancelled = true }
  }, [authLoading, isAuthenticated, readOverview, reloadKey])

  const reload = useCallback(() => setReloadKey((value) => value + 1), [])
  const renews = renewsAutomatically(overview)

  return (
    <>
      <PlanComparison authLoading={authLoading} isAuthenticated={isAuthenticated} onChanged={reload} renews={renews} />
      <BillingOverview authLoading={authLoading} isAuthenticated={isAuthenticated} overview={overview} />
      <CancelSubscriptionSelfService isAuthenticated={isAuthenticated} visible={renews} />
    </>
  )
}
