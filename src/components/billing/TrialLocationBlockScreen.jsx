import { TRIAL_LOCATION_BLOCK_COPY } from './trialLocationRestriction.js'

export default function TrialLocationBlockScreen({ onBackToSignIn }) {
  return (
    <main className="trial-location-block-screen">
      <div className="trial-location-block-copy" role="alert">
        {TRIAL_LOCATION_BLOCK_COPY.map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
      </div>
      <button
        type="button"
        className="secondary-button trial-location-block-sign-out"
        onClick={() => onBackToSignIn?.()}
      >
        Back to sign in
      </button>
    </main>
  )
}