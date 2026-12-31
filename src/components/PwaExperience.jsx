import { createPortal } from 'react-dom'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  applyServiceWorkerUpdate,
  canApplyAppUpdate,
  controllerChangeReloadAction,
  isNativeCaptureActive,
  isSameServiceWorkerVersion,
  isStandaloneDisplayMode,
  PWA_APP_VERSION,
  PWA_CACHE_VERSION,
  registerServiceWorker,
  readServiceWorkerVersion,
  recallServiceWorkerVersion,
  reloadPage,
  rememberServiceWorkerVersion,
  requestServiceWorkerUpdate,
  trackNativeCapture,
} from '../registerServiceWorker.js'
import IphoneLaunchNotice from './IphoneLaunchNotice.jsx'
import { isWebAppModeBlockEnabled } from '../services/webAppModeBlock.js'
import { getBrowserInstallDevice, getSocialInstallDevice } from './socialBrowserInstallGuide.js'
import { isAppUpdateBlocked, subscribeAppUpdateGate } from '../services/appUpdateGate.js'
import { APP_UPDATE_REQUEST, checkAppRelease, postponeAppReleaseUpdate, setAppReleaseMessage, useAppRelease } from '../services/appRelease.js'
import { useTranslation } from 'react-i18next'
import { updateCardCopy } from '../content/updateCard.js'

function getInitialOnlineStatus() {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false
}

const SOCIAL_INSTALL_DISMISS_KEY = 'infoonthego:social-install-dismissed'

function getInitialSocialGuideDismissed() {
  try {
    return window.sessionStorage.getItem(SOCIAL_INSTALL_DISMISS_KEY) === '1'
  } catch {
    return false
  }
}

// Install steps per device and browser, matching the install guides in Tips & Updates.
// In-app browsers (Instagram, Facebook, TikTok …) first need the page opened in a real browser.
const IN_APP_STEPS = {
  // iPhone and iPad: the steps are SafariSteps below (Menu, More or Share).
  iphone: { browser: 'Safari' },
  ipad: { browser: 'Safari' },
  android: {
    browser: 'Chrome',
    steps: [
      'Tap ••• and choose **“Open in external browser”** or **“Open in Chrome”**.',
      'In Chrome, tap **⋮** at the top right.',
      'Tap **Install app** or **Add to Home screen**, then **Install**.',
    ],
  },
  samsung: {
    browser: 'Samsung Internet',
    steps: [
      'Tap ••• and choose **“Open in external browser”** or **“Open in Samsung Internet”**.',
      'In Samsung Internet, tap **Menu ≡** at the bottom right.',
      'Tap **Add page to → Home screen**, then **Add**.',
    ],
  },
}

const BROWSER_STEPS = {
  // iPhone and iPad use SafariSteps below.
  android: ['Tap **⋮** at the top right.', 'Tap **Install app** or **Add to Home screen**.', 'Tap **Install**.'],
  samsung: ['Tap **Menu ≡** at the bottom right.', 'Tap **Add page to → Home screen**.', 'Tap **Add**.'],
  'windows-chrome': ['Click **⋮** at the top right.', 'Choose **Cast, save and share → Install page as app**.', 'Click **Install**.'],
  'windows-edge': ['Click **•••** (Settings and more) at the top right.', 'Choose **More tools → Apps → Install this site as an app**.', 'Click **Install**.'],
  'mac-safari': ['Click **File** in the menu bar.', 'Choose **Add to Dock**.', 'Keep the name InfoOnTheGo and click **Add**.'],
  'mac-chrome': ['Click **⋮** at the top right.', 'Choose **Cast, save and share → Install page as app**.', 'Click **Install**.'],
}

// Step text marks the button and menu names in **bold**.
function StepText({ text }) {
  return text.split('**').map((part, index) => (index % 2 ? <strong key={index}>{part}</strong> : part))
}

export const NO_INSTALLATION_REQUIRED = 'No installation required – you can also use InfoOnTheGo directly in your browser.'

// iPhone and iPad Safari: depending on the Safari layout, the Share menu is reached
// through Menu (≡), More (•••) or Share itself, so the guide shows all three icons.
const SAFARI_DEVICES = new Set(['iphone', 'ipad'])
const SAFARI_OPEN_STEP = 'Tap ••• or the share menu and choose **“Open in external browser”** or **“Open in Safari”**.'

function SafariIcon({ name }) {
  const common = { 'aria-hidden': true, focusable: 'false', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }
  if (name === 'menu') return <svg {...common}><path d="M4 6.5h16M4 12h16M4 17.5h16" /></svg>
  if (name === 'more') return <svg {...common} stroke="none" fill="currentColor"><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></svg>
  return <svg {...common}><path d="M9 9.5H6.5v11h11v-11H15M12 3v11M8.5 6.5 12 3l3.5 3.5" /></svg>
}

function SafariSteps({ inApp }) {
  return (
    <ol className="pwa-social-install-steps">
      {inApp ? <li><StepText text={SAFARI_OPEN_STEP} /></li> : null}
      <li className="pwa-safari-icons-step">
        <strong>Find one of these icons in Safari:</strong>
        <ul className="pwa-safari-icons" aria-label="Safari icons">
          <li><SafariIcon name="menu" /><span>Menu</span></li>
          <li><SafariIcon name="more" /><span>More</span></li>
          <li><SafariIcon name="share" /><span>Share</span></li>
        </ul>
      </li>
      <li>Tap Share if the menu opens.</li>
      <li><strong>Tap Add to Home Screen.</strong></li>
      <li><strong>Turn off Open as Web App, then tap Add.</strong></li>
      <li>If Open as Web App is not shown, use InfoOnTheGo in the browser.</li>
    </ol>
  )
}

// The one install guide: in in-app browsers, on the sign-in page, and wherever the
// browser offers installation. It sits in the normal page flow, so it never covers
// the logo, buttons or fields, and installation is always optional.
export function InstallGuide({ device = null, inApp = false, canInstall = false, compact = false, onInstall, onDismiss }) {
  // Installed web app mode is temporarily blocked (src/services/webAppModeBlock.js):
  // no install button and no install steps; in-app browsers only get the step
  // that opens a real browser. iPhone and iPad keep the Home Screen shortcut
  // with Open as Web App off.
  const blocked = isWebAppModeBlockEnabled()
  const inAppGuide = inApp ? (IN_APP_STEPS[device] || IN_APP_STEPS.iphone) : null
  const safari = !compact && SAFARI_DEVICES.has(inApp ? (IN_APP_STEPS[device] ? device : 'iphone') : device)
  const allSteps = compact || safari ? [] : ((inAppGuide ? inAppGuide.steps : BROWSER_STEPS[device]) || [])
  const steps = blocked ? (inAppGuide ? allSteps.slice(0, 1) : []) : allSteps
  return (
    <div className={`pwa-social-install${compact ? ' is-compact' : ''}${safari ? ' is-safari' : ''}`} role="region" aria-label={blocked ? 'Open InfoOnTheGo in your browser' : 'Install InfoOnTheGo'}>
      <div className="pwa-social-install-text">
        <strong className="pwa-social-install-title">{blocked ? 'Open InfoOnTheGo in your browser' : 'Install InfoOnTheGo'}</strong>
        {blocked ? (
          <p className="pwa-social-install-optional"><strong>Installed web app mode is temporarily unavailable.</strong> Use InfoOnTheGo directly in your browser.</p>
        ) : (
          <p className="pwa-social-install-optional"><strong>Installation is optional.</strong> {NO_INSTALLATION_REQUIRED}</p>
        )}
        {safari ? <IphoneLaunchNotice compact showOptions /> : null}
        {canInstall && !inApp && !blocked ? (
          <button className="pwa-social-install-action" type="button" onClick={onInstall}>Install app</button>
        ) : null}
        {safari ? <SafariSteps inApp={inApp} /> : null}
        {steps.length ? (
          <ol className="pwa-social-install-steps">
            {steps.map((step) => <li key={step}><StepText text={step} /></li>)}
          </ol>
        ) : null}
        {inAppGuide ? <p>If these options are unavailable, copy the link and open it directly in {inAppGuide.browser}.</p> : null}
      </div>
      <button className="pwa-social-install-close" type="button" aria-label="Dismiss installation guide" onClick={onDismiss}>
        Close
      </button>
    </div>
  )
}

// Kept for the in-app browser case.
export function SocialInstallGuide({ device = 'iphone', onDismiss }) {
  return <InstallGuide device={device} inApp onDismiss={onDismiss} />
}

function PwaDiagnostics({
  installed,
  online,
  serviceWorkerStatus,
  showDiagnostics = false,
  updateAvailable,
}) {
  if (!import.meta.env.DEV || !showDiagnostics) return null

  return (
    <details className="pwa-diagnostics">
      <summary>PWA diagnostics</summary>
      <dl>
        <div><dt>Service worker</dt><dd>{serviceWorkerStatus}</dd></div>
        <div><dt>Cache version</dt><dd>{PWA_CACHE_VERSION}</dd></div>
        <div><dt>Installerad</dt><dd>{installed ? 'Ja' : 'Nej'}</dd></div>
        <div><dt>Nätverk</dt><dd>{online ? 'Online' : 'Offline'}</dd></div>
        <div><dt>Ny version</dt><dd>{updateAvailable ? 'Ja' : 'Nej'}</dd></div>
        <div><dt>Appversion</dt><dd>{PWA_APP_VERSION}</dd></div>
      </dl>
    </details>
  )
}

// Required update (off by default; see APP_REQUIRED_UPDATE_LEVEL). It reuses
// the update gate: while a payment, scan or the camera is in progress only a
// notice is shown, so the activity can finish. After that the app is covered
// until the update is installed, and Update now can be pressed again if it fails.
function updateGateBusy() {
  return isAppUpdateBlocked() || isNativeCaptureActive()
}

function useUpdateGateBusy() {
  const [busy, setBusy] = useState(updateGateBusy)
  useEffect(() => {
    const refresh = () => setBusy(updateGateBusy())
    const stopGate = subscribeAppUpdateGate(refresh)
    // The system camera has no event of its own; check it once a second.
    const timer = window.setInterval(refresh, 1000)
    document.addEventListener('visibilitychange', refresh)
    refresh()
    return () => {
      stopGate()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  return busy
}

function RequiredUpdate({ copy, message, onUpdate }) {
  const busy = useUpdateGateBusy()
  const buttonRef = useRef(null)
  const failed = message === 'Update failed. Please try again.'
  const working = message === 'Updating…' || message === 'Checking for the latest version…'

  useEffect(() => {
    if (busy) return undefined
    const shell = document.querySelector('.app-shell')
    shell?.setAttribute('inert', '')
    document.body.classList.add('required-update-open')
    buttonRef.current?.focus({ preventScroll: true })
    return () => {
      shell?.removeAttribute('inert')
      document.body.classList.remove('required-update-open')
    }
  }, [busy])

  if (typeof document === 'undefined') return null
  if (busy) {
    return createPortal(
      <div className="pwa-banner is-update is-required-waiting" role="status" aria-live="polite">
        <div>
          <strong>{copy.requiredTitle}</strong>
          <span>{copy.requiredWaiting}</span>
        </div>
      </div>,
      document.body,
    )
  }
  return createPortal(
    <div className="required-update" role="alertdialog" aria-modal="true" aria-labelledby="required-update-title" aria-describedby="required-update-body">
      <div className="required-update-card">
        <h2 id="required-update-title">{copy.requiredTitle}</h2>
        <p id="required-update-body">{copy.requiredBody}</p>
        {message ? <p className="required-update-status" role="status">{copy.status(message)}</p> : null}
        <button type="button" disabled={working} onClick={onUpdate} ref={buttonRef}>
          {failed ? copy.tryAgain : copy.updateNow}
        </button>
      </div>
    </div>,
    document.body,
  )
}

function PwaExperience({ showDiagnostics = false, showInstallGuide = false, showUpdateCard = false }) {
  const [deferredPrompt, setDeferredPrompt] = useState(null)
  const [installed, setInstalled] = useState(() => isStandaloneDisplayMode())
  const [socialGuideDismissed, setSocialGuideDismissed] = useState(getInitialSocialGuideDismissed)
  const socialPlatform = getSocialInstallDevice(
    typeof navigator === 'undefined' ? '' : navigator.userAgent,
    typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints,
  )
  const [installStatus, setInstallStatus] = useState('')
  const [online, setOnline] = useState(getInitialOnlineStatus)
  const [serviceWorkerStatus, setServiceWorkerStatus] = useState('not-registered')
  const [updateRegistration, setUpdateRegistration] = useState(null)
  const registrationRef = useRef(null)
  const controllerChangeHandledRef = useRef(false)
  const updateInProgressRef = useRef(false)
  // Update now asked for this take-over: it always reloads, also when the new
  // worker has the same version.
  const userUpdateRequestedRef = useRef(false)
  const updateTimeoutRef = useRef(null)
  const release = useAppRelease()
  const { i18n } = useTranslation()
  const updateCopy = updateCardCopy(i18n?.resolvedLanguage || i18n?.language)

  useEffect(() => {
    function handleOnline() {
      setOnline(true)
      requestServiceWorkerUpdate(registrationRef.current)
      if (import.meta.env.PROD) void checkAppRelease()
    }

    function handleOffline() {
      setOnline(false)
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  useEffect(() => {
    function handleBeforeInstallPrompt(event) {
      if (isStandaloneDisplayMode()) return

      event.preventDefault()
      setDeferredPrompt(event)
      setInstallStatus('')
    }

    function handleInstalled() {
      setDeferredPrompt(null)
      setInstalled(true)
      setInstallStatus('InfoOnTheGo is installed.')
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('appinstalled', handleInstalled)

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleInstalled)
    }
  }, [])

  useEffect(() => {
    let cleanupRegistration = () => {}
    let disposed = false
    let updateInterval = null
    const hadControllerAtStart = typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller)
    let deferredReload = false
    // The version of the worker that controlled this page at start ('' when
    // unknown, for example an older worker without the answer).
    let startVersion = ''
    if (hadControllerAtStart) {
      readServiceWorkerVersion(navigator.serviceWorker.controller).then((version) => {
        if (!version || disposed) return
        startVersion = version
        rememberServiceWorkerVersion(version)
      })
    }

    // Keep the existing automatic worker lifecycle for worker/cache fixes.
    // Ordinary application releases are detected separately by build ID and
    // are not automatically reloaded by the version check.
    function tryApplyWaitingUpdate(registration) {
      if (!registration?.waiting || updateInProgressRef.current) return false
      if (!canApplyAppUpdate({
        activeElement: document.activeElement,
        blocked: isAppUpdateBlocked(),
        captureActive: isNativeCaptureActive(),
      })) return false
      setServiceWorkerStatus('updating')
      return applyServiceWorkerUpdate(registration)
    }

    function applyAvailableUpdate(registration) {
      setUpdateRegistration(registration)
      tryApplyWaitingUpdate(registration)
    }

    if (import.meta.env.PROD) {
      void checkAppRelease()
      updateInterval = window.setInterval(() => {
        void checkAppRelease()
        requestServiceWorkerUpdate(registrationRef.current)
        tryApplyWaitingUpdate(registrationRef.current)
      }, 5 * 60 * 1000)
    }

    registerServiceWorker({
      onStatusChange: setServiceWorkerStatus,
      onUpdateAvailable: applyAvailableUpdate,
    }).then((result) => {
      if (disposed) { result.cleanup?.(); return }
      if (result.cleanup) cleanupRegistration = result.cleanup
      if (!result.registration) return

      registrationRef.current = result.registration
      requestServiceWorkerUpdate(result.registration)
    })

    const stopTrackingNativeCapture = trackNativeCapture(document)
    const stopGate = subscribeAppUpdateGate(() => tryApplyWaitingUpdate(registrationRef.current))

    function handleVisibilityChange() {
      // Dold sida: inmatning är redan avbruten. Vänta bara på kamera, skanning
      // eller betalning så att bilden/köpet inte tappas.
      if (
        document.visibilityState === 'hidden'
        && deferredReload
        && !isNativeCaptureActive()
        && !isAppUpdateBlocked()
      ) {
        deferredReload = false
        reloadPage('sw-update-deferred')
        return
      }
      if (document.visibilityState === 'visible') {
        requestServiceWorkerUpdate(registrationRef.current)
        if (import.meta.env.PROD) void checkAppRelease()
        tryApplyWaitingUpdate(registrationRef.current)
      }
    }

    function handleControllerChange() {
      setServiceWorkerStatus('activated')
      setUpdateRegistration(null)
      updateInProgressRef.current = false
      if (updateTimeoutRef.current) window.clearTimeout(updateTimeoutRef.current)
      setAppReleaseMessage('')

      // Reload once when a new root worker replaces an older one. This also
      // migrates older iPhone installations that were controlled by
      // place-push-sw.js. The first install does not reload (the page is
      // already fresh), and a reload never interrupts typing: it waits until
      // the page is hidden.
      if (controllerChangeHandledRef.current) return
      controllerChangeHandledRef.current = true
      // Only a worker with a new version reloads the page (31 Dec 2026).
      // The version before is this page's start version, or the last known
      // one when the start answer had not arrived yet.
      const userRequested = userUpdateRequestedRef.current
      const versionBefore = startVersion || recallServiceWorkerVersion()
      const decide = () => {
        const action = controllerChangeReloadAction({
          activeElement: document.activeElement,
          blocked: isAppUpdateBlocked(),
          captureActive: isNativeCaptureActive(),
          hadControllerAtStart: hadControllerAtStart || userRequested,
        })
        if (action === 'now') reloadPage('sw-update')
        else if (action === 'defer') deferredReload = true
      }
      const versionAfterRead = readServiceWorkerVersion(navigator.serviceWorker?.controller)
      versionAfterRead.then((versionAfter) => { if (versionAfter) rememberServiceWorkerVersion(versionAfter) })
      // No known version before (older worker), or Update now: decide at once,
      // exactly as before.
      if (userRequested || !versionBefore) {
        decide()
        return
      }
      versionAfterRead.then((versionAfter) => {
        if (disposed) return
        if (isSameServiceWorkerVersion(versionBefore, versionAfter)) {
          // Nothing new: a later real update in this session may still reload.
          controllerChangeHandledRef.current = false
          return
        }
        decide()
      })
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    navigator.serviceWorker?.addEventListener?.('controllerchange', handleControllerChange)

    return () => {
      disposed = true
      stopTrackingNativeCapture()
      stopGate()
      cleanupRegistration()
      if (updateInterval) window.clearInterval(updateInterval)
      if (updateTimeoutRef.current) window.clearTimeout(updateTimeoutRef.current)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      navigator.serviceWorker?.removeEventListener?.('controllerchange', handleControllerChange)
    }
  }, [])

  async function installApp() {
    if (!deferredPrompt) return

    const promptEvent = deferredPrompt
    setDeferredPrompt(null)

    try {
      await promptEvent.prompt()
      const choice = await promptEvent.userChoice

      if (choice?.outcome === 'accepted') {
        setInstallStatus('Installation started.')
      } else {
        setInstallStatus('Installation cancelled.')
      }
    } catch {
      setInstallStatus('Installation could not start right now.')
    }
  }

  const updateNow = useCallback(async () => {
    if (updateInProgressRef.current) return
    const safeToUpdate = () => canApplyAppUpdate({
      activeElement: document.activeElement,
      blocked: isAppUpdateBlocked(),
      captureActive: isNativeCaptureActive(),
    })
    if (!safeToUpdate()) {
      setAppReleaseMessage('Finish your current activity before updating.')
      return
    }
    updateInProgressRef.current = true
    setAppReleaseMessage('Checking for the latest version…')
    const checked = await checkAppRelease()
    if (!checked || !safeToUpdate()) {
      updateInProgressRef.current = false
      setAppReleaseMessage(checked ? 'Finish your current activity before updating.' : 'Update failed. Please try again.')
      return
    }

    // Respect the same gate again after the network request. A payment or
    // camera activity could have started while the request was in flight.
    const registration = registrationRef.current
    if (!checked.available) {
      updateInProgressRef.current = false
      setAppReleaseMessage('Your app is up to date')
      return
    }
    if (registration?.waiting && navigator.serviceWorker?.controller && !controllerChangeHandledRef.current) {
      try {
        setServiceWorkerStatus('updating')
        setAppReleaseMessage('Updating…')
        userUpdateRequestedRef.current = true
        if (applyServiceWorkerUpdate(registration)) {
          updateTimeoutRef.current = window.setTimeout(() => {
            updateInProgressRef.current = false
            setAppReleaseMessage('Update failed. Please try again.')
          }, 12000)
          return
        }
      } catch {
        updateInProgressRef.current = false
        setAppReleaseMessage('Update failed. Please try again.')
        return
      }
    }
    // Normal app builds can change without changes to the service worker.
    setAppReleaseMessage('Updating…')
    updateTimeoutRef.current = window.setTimeout(() => {
      updateInProgressRef.current = false
      setAppReleaseMessage('Update failed. Please try again.')
    }, 12000)
    try { reloadPage('manual-update') } catch {
      window.clearTimeout(updateTimeoutRef.current)
      updateInProgressRef.current = false
      setAppReleaseMessage('Update failed. Please try again.')
    }
  }, [])

  useEffect(() => {
    window.addEventListener(APP_UPDATE_REQUEST, updateNow)
    return () => window.removeEventListener(APP_UPDATE_REQUEST, updateNow)
  }, [updateNow])

  function dismissSocialGuide() {
    setSocialGuideDismissed(true)
    try {
      window.sessionStorage.setItem(SOCIAL_INSTALL_DISMISS_KEY, '1')
    } catch {
      // The guide is still dismissed in the current component.
    }
  }

  // One install guide, never in the installed app and never after Close in this session:
  // in in-app browsers, on the sign-in page, and wherever the browser offers installation.
  const browserDevice = getBrowserInstallDevice(
    typeof navigator === 'undefined' ? '' : navigator.userAgent,
    typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints,
  )
  const showSocialGuide = Boolean(socialPlatform && !installed && !socialGuideDismissed)
  const showBrowserGuide = Boolean(!socialPlatform && !installed && !socialGuideDismissed && (showInstallGuide || deferredPrompt))

  return (
    <aside className="pwa-experience" aria-label="Appstatus">
      {!online && (
        <div className="pwa-banner is-offline" role="status" aria-live="polite">
          <strong>Offline</strong>
          <span>Du kan fortsätta använda tidigare öppnad appvy. Moln- och nätfunktioner väntar tills nätet är tillbaka.</span>
        </div>
      )}

      {release.available && release.required ? (
        <RequiredUpdate copy={updateCopy} message={release.message} onUpdate={updateNow} />
      ) : null}

      {showUpdateCard && release.available && !release.required && !release.laterDismissed && (
        <div className="pwa-banner is-update" role="status" aria-live="polite">
          <div>
            <strong>{updateCopy.title}</strong>
            <span>{updateCopy.body}</span>
            {release.message ? <span className="pwa-update-status">{updateCopy.status(release.message)}</span> : null}
          </div>
          <button type="button" onClick={updateNow}>
            {updateCopy.updateNow}
          </button>
          <button type="button" className="pwa-update-later" onClick={postponeAppReleaseUpdate}>
            {updateCopy.later}
          </button>
        </div>
      )}

      {showSocialGuide && (
        <SocialInstallGuide device={socialPlatform} onDismiss={dismissSocialGuide} />
      )}

      {showBrowserGuide && (
        <InstallGuide
          canInstall={Boolean(deferredPrompt)}
          compact={!showInstallGuide}
          device={browserDevice}
          onDismiss={dismissSocialGuide}
          onInstall={installApp}
        />
      )}

      {installStatus && (
        <p className="pwa-status-message" role="status" aria-live="polite">
          {installStatus}
        </p>
      )}

      {(!online || showDiagnostics) && (
      <div className={`pwa-network-pill ${online ? 'is-online' : 'is-offline'}`} aria-live="polite">
        {online ? 'Online' : 'Offline'}
      </div>
      )}

      <PwaDiagnostics
        installed={installed}
        online={online}
        serviceWorkerStatus={serviceWorkerStatus}
        showDiagnostics={showDiagnostics}
        updateAvailable={Boolean(updateRegistration || release.available)}
      />
    </aside>
  )
}

export default PwaExperience
