import PwaExperience from '../PwaExperience.jsx'
import StartupScreen from './StartupScreen.jsx'

// Shown while sign-in, profile and the location gate are checked: the shared
// start view (logo and a small loading indicator on the full dark background).
// The status stays available to screen readers.
function AppLoadingScreen() {
  return (
    <main className="app-shell welcome-shell" aria-busy="true">
      <PwaExperience />
      <StartupScreen announce={false} />
      <section className="sr-only" role="status" aria-live="polite">
        <h1>Kontrollerar åtkomst</h1>
        <p>Väntar på session och plats...</p>
      </section>
    </main>
  )
}

export default AppLoadingScreen
