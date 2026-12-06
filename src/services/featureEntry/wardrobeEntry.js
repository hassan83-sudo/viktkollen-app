import { loadSubscriptionAccess } from '../featureAccess/featureAccessClient.js'
import { preloadFeatureEntry, registerFeatureEntry } from './featureEntry.js'

// Same entry path as the meal calendar (3fd7981e): start the shared,
// cached subscription check (ac4f04a) as soon as the Min garderob card is
// touched or focused, so the wardrobe opens without the wait screen.
// The wardrobe view is already in the main bundle, so its chunk is a no-op.
export const WARDROBE_ENTRY_ID = 'wardrobe'
const noChunk = () => Promise.resolve(null)

registerFeatureEntry(WARDROBE_ENTRY_ID, {
  load: noChunk,
  loadAccess: () => loadSubscriptionAccess('subscriptionFeatures'),
})

export function preloadWardrobe() {
  return preloadFeatureEntry(WARDROBE_ENTRY_ID)
}
