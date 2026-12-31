import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './i18n/index.js'
import { installPullHoldRefresh } from './services/pullHoldRefresh.js'
import { installCameraForegroundRelease } from './features/shared/camera/cameraLifecycle.js'
import { installCameraStartGuard } from './features/shared/camera/cameraStartGuard.js'
// TEMPORARY: admin-only click-sound diagnostics (remove when the cause is found).
import { installSoundDiagnosticsIfEnabled } from './features/diagnostics/soundDiagnostics.js'
import './features/place/familyMapDomEnhancer.js'
import './features/account/passwordSettingsEnhancer.js'
import './features/social/ambientSoundEnhancer.js'
import './features/social/chatTranslationEnhancer.js'
import App from './App.jsx'
import AppErrorBoundary from './components/AppErrorBoundary.jsx'
import './dark-theme.css'
import './components/AiCoachOverlay.mobile.css'
import './components/ReadySection.mobile.css'
import './components/PlaceSection.mobile.css'
import './components/FamilyMap.mobile.css'
import './components/FamilyMap.live.css'
import './components/PlaceCheckin.mobile.css'
import './components/PlaceHistory.mobile.css'
import './components/PlaceBatterySaver.mobile.css'
import './features/social/SocialStage.mobile.css'
import './features/social/SocialRoom.mobile.css'
// A11Y-8B: global accessibility overrides, imported last so they apply on
// top of the base theme and component styles.
import './styles/accessibility.css'
import { installFocusVisibility } from './services/accessibilityFocusVisibility.js'
import { noteStartupBoot } from './services/startupDiagnostics.js'
import { shouldBlockWebAppMode } from './services/webAppModeBlock.js'
import WebAppModeBlock from './components/WebAppModeBlock.jsx'
// Start diagnostics: notes this page load before the app renders (no change
// to the start itself, a few bytes in sessionStorage).
noteStartupBoot()
// Ingen kamera får starta innan användaren har tryckt någonstans (t.ex. vid uppstart på Hem).
installCameraStartGuard()
installCameraForegroundRelease()
// Runs only on a device where the admin switched diagnostics on.
installSoundDiagnosticsIfEnabled()
installPullHoldRefresh()

// A11Y-8I: keep keyboard focus visible above the fixed bottom navigation and
// inside horizontal chip rows (WCAG 2.4.11).
installFocusVisibility()

// Installed web app mode is temporarily blocked (src/services/webAppModeBlock.js):
// the block screen replaces the whole app before anything in it starts.
const blockWebAppMode = shouldBlockWebAppMode()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AppErrorBoundary area="root" title="Appen kunde inte visas">
      {blockWebAppMode ? <WebAppModeBlock /> : <App />}
    </AppErrorBoundary>
  </StrictMode>,
)
