import PwaExperience from '../PwaExperience.jsx'
import StartupScreen from './StartupScreen.jsx'

// Shown while the sign-in is checked: the shared start view (logo and a small
// loading indicator on the full dark background). The status stays available
// to screen readers.
function AppLoadingScreen() {
  return (
    <main className="app-shell welcome-shell" aria-busy="true">
      <PwaExperience />
      <StartupScreen announce={false} />
      <section className="sr-only" role="status" aria-live="polite">
        <h1>Kontrollerar inloggning</h1>
        <p>Väntar på Supabase-session...</p>
      </section>
    </main>
  )
}

export default AppLoadingScreen
