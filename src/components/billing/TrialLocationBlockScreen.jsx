import { LOCATION_RESTRICTION_MESSAGE } from './trialLocationRestriction.js'

export default function TrialLocationBlockScreen() {
  return (
    <main className="app-shell">
      <p role="alert">{LOCATION_RESTRICTION_MESSAGE}</p>
    </main>
  )
}
