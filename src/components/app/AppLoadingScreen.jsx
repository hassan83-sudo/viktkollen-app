import PwaExperience from '../PwaExperience.jsx'

// Shown while the sign-in is checked. Nothing is painted but the app
// background, so the start view appears in one step once the checks are done.
// The status stays available to screen readers.
function AppLoadingScreen() {
  return (
    <main className="app-shell welcome-shell" aria-busy="true">
      <PwaExperience />
      <section className="sr-only" role="status" aria-live="polite">
        <h1>Kontrollerar inloggning</h1>
        <p>Väntar på Supabase-session...</p>
      </section>
    </main>
  )
}

export default AppLoadingScreen
