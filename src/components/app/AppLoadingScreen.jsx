import PwaExperience from '../PwaExperience.jsx'

// Shown while sign-in, profile and the location gate are checked. Nothing is
// painted but the app background, so Home appears in one step afterwards.
// The status stays available to screen readers.
function AppLoadingScreen() {
  return (
    <main className="app-shell welcome-shell" aria-busy="true">
      <PwaExperience />
      <section className="sr-only" role="status" aria-live="polite">
        <h1>Kontrollerar åtkomst</h1>
        <p>Väntar på session och plats...</p>
      </section>
    </main>
  )
}

export default AppLoadingScreen
