import { useEffect, useState } from 'react'
import { loadSubscriptionAccess } from '../../services/featureAccess/featureAccessClient.js'
import { peekFeatureChunkReady, preloadFeatureEntry } from '../../services/featureEntry/featureEntry.js'
import { useFeatureAccess } from '../../services/featureAccess/useFeatureAccess.js'
import TrialOffer from './TrialOffer.jsx'
import SubscriptionPageButton from './SubscriptionPageButton.jsx'

export default function FeatureEntryGate({ children, entryId, feature = 'subscriptionFeatures', onBack }) {
  const access = useFeatureAccess(feature, { load: loadSubscriptionAccess })
  const [chunkReady, setChunkReady] = useState(() => peekFeatureChunkReady(entryId))

  useEffect(() => {
    let live = true
    setChunkReady(peekFeatureChunkReady(entryId))
    void preloadFeatureEntry(entryId).finally(() => {
      if (live) setChunkReady(true)
    })
    return () => { live = false }
  }, [entryId])

  if (access.state === 'allowed' && chunkReady) return children
  return (
    <section>
      {onBack && <button type="button" className="secondary-button" onClick={onBack}>← Tillbaka</button>}
      {access.state === 'locked' ? (
        <>
          <p role="status">Den här funktionen ingår i provperioden och abonnemanget för 12 kr/månad. Din sparade information finns kvar.</p>
          <SubscriptionPageButton />
          <TrialOffer onStarted={access.ensure} />
        </>
      ) : access.state === 'checking' ? (
        <p role="status">Kontrollerar ditt abonnemang…</p>
      ) : null}
    </section>
  )
}
