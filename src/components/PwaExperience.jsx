import { useEffect, useRef, useState } from 'react'
import {
  applyServiceWorkerUpdate,
  canApplyAppUpdate,
  controllerChangeReloadAction,
  isNativeCaptureActive,
  isStandaloneDisplayMode,
  PWA_APP_VERSION,
  PWA_CACHE_VERSION,
  registerServiceWorker,
  reloadPage,
  requestServiceWorkerUpdate,
  trackNativeCapture,
} from '../registerServiceWorker.js'
import { getSocialInstallPlatform } from './socialBrowserInstallGuide.js'
import { isAppUpdateBlocked, subscribeAppUpdateGate } from '../services/appUpdateGate.js'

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

function SocialInstallGuide({ platform, onDismiss }) {
  return (
    <div
      className="pwa-install-card"
      role="region"
      aria-label="Install InfoOnTheGo"
      style={{
        position: 'fixed',
        top: 'calc(env(safe-area-inset-top, 0px) + 8px)',
        left: '50%',
        transform: 'translateX(-50%)',
        width: 'min(420px, calc(100vw - 24px))',
        boxSizing: 'border-box',
        zIndex: 100,
        display: 'flex',
        alignItems: 'flex-start',
        flexDirection: 'row',
        gap: 8,
        padding: 12,
      }}
    >
      <span style={{ flex: 1 }}>
        <strong>Install InfoOnTheGo</strong>
        <span style={{ display: 'block', marginTop: 6 }}>
          {platform === 'ios'
            ? 'Tap ••• or the share menu and choose Open in Safari. Then tap Share → Add to Home Screen.'
            : 'Tap ••• and choose Open in Chrome or your browser. Then open the browser menu → Install app or Add to Home screen.'}
        </span>
        <span style={{ display: 'block', marginTop: 6 }}>
          {platform === 'ios'
            ? 'If unavailable, copy this link and open it in Safari.'
            : 'If unavailable, copy this link and open it in Chrome.'}
          {' '}Installation is optional.
        </span>
      </span>
      <button type="button" aria-label="Dismiss installation guide" onClick={onDismiss} style={{ flexShrink: 0, minHeight: 44, minWidth: 44 }}>
        Close
      </button>
    </div>
  )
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

function PwaExperience({ showDiagnostics = false }) {
  const [deferredPrompt, setDeferredPrompt] = useState(null)
  const [installed, setInstalled] = useState(() => isStandaloneDisplayMode())
  const [socialGuideDismissed, setSocialGuideDismissed] = useState(getInitialSocialGuideDismissed)
  const socialPlatform = getSocialInstallPlatform(
    typeof navigator === 'undefined' ? '' : navigator.userAgent,
    typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints,
  )
  const [installStatus, setInstallStatus] = useState('')
  const [online, setOnline] = useState(getInitialOnlineStatus)
  const [serviceWorkerStatus, setServiceWorkerStatus] = useState('not-registered')
  const [updateRegistration, setUpdateRegistration] = useState(null)
  const registrationRef = useRef(null)
  const controllerChangeHandledRef = useRef(false)
  const updateRequestedRef = useRef(false)

  useEffect(() => {
    function handleOnline() {
      setOnline(true)
      requestServiceWorkerUpdate(registrationRef.current)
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
      setInstallStatus('InfoOnTheGo är installerad.')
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
    let updateInterval = null
    const hadControllerAtStart = typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller)
    let deferredReload = false

    function tryApplyWaitingUpdate(registration) {
      if (!registration?.waiting) return false
      if (!canApplyAppUpdate({
        activeElement: document.activeElement,
        blocked: isAppUpdateBlocked(),
        captureActive: isNativeCaptureActive(),
      })) return false
      setServiceWorkerStatus('updating')
      updateRequestedRef.current = true
      return applyServiceWorkerUpdate(registration)
    }

    function applyAvailableUpdate(registration) {
      setUpdateRegistration(registration)
      tryApplyWaitingUpdate(registration)
    }

    registerServiceWorker({
      onStatusChange: setServiceWorkerStatus,
      onUpdateAvailable: applyAvailableUpdate,
    }).then((result) => {
      if (result.cleanup) cleanupRegistration = result.cleanup
      if (!result.registration) return

      registrationRef.current = result.registration
      requestServiceWorkerUpdate(result.registration)
      updateInterval = window.setInterval(() => {
        requestServiceWorkerUpdate(registrationRef.current)
        tryApplyWaitingUpdate(registrationRef.current)
      }, 5 * 60 * 1000)
    })

    const stopTrackingNativeCapture = trackNativeCapture(document)
    const stopGate = subscribeAppUpdateGate(() => {
      tryApplyWaitingUpdate(registrationRef.current)
    })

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
        reloadPage()
        return
      }
      if (document.visibilityState === 'visible') {
        requestServiceWorkerUpdate(registrationRef.current)
        tryApplyWaitingUpdate(registrationRef.current)
      }
    }

    function handleControllerChange() {
      setServiceWorkerStatus('activated')
      setUpdateRegistration(null)

      // Reload once when a new root worker replaces an older one. This also
      // migrates older iPhone installations that were controlled by
      // place-push-sw.js. The first install does not reload (the page is
      // already fresh), and a reload never interrupts typing: it waits until
      // the page is hidden.
      if (controllerChangeHandledRef.current) return
      controllerChangeHandledRef.current = true
      const action = controllerChangeReloadAction({
        activeElement: document.activeElement,
        blocked: isAppUpdateBlocked(),
        captureActive: isNativeCaptureActive(),
        hadControllerAtStart,
      })
      if (action === 'now') reloadPage()
      else if (action === 'defer') deferredReload = true
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    navigator.serviceWorker?.addEventListener?.('controllerchange', handleControllerChange)

    return () => {
      stopTrackingNativeCapture()
      stopGate()
      cleanupRegistration()
      if (updateInterval) window.clearInterval(updateInterval)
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
        setInstallStatus('Installationen startade.')
      } else {
        setInstallStatus('Installationen avbröts.')
      }
    } catch {
      setInstallStatus('Installationen kunde inte starta just nu.')
    }
  }

  function updateNow() {
    const registration = updateRegistration || registrationRef.current
    if (!registration) return
    if (!canApplyAppUpdate({
      activeElement: document.activeElement,
      blocked: isAppUpdateBlocked(),
      captureActive: isNativeCaptureActive(),
    })) return

    updateRequestedRef.current = true
    setServiceWorkerStatus('updating')
    const requested = applyServiceWorkerUpdate(registration)
    if (!requested) requestServiceWorkerUpdate(registration)
  }

  function dismissSocialGuide() {
    setSocialGuideDismissed(true)
    try {
      window.sessionStorage.setItem(SOCIAL_INSTALL_DISMISS_KEY, '1')
    } catch {
      // The guide is still dismissed in the current component.
    }
  }

  const showSocialGuide = Boolean(socialPlatform && !installed && !socialGuideDismissed)
  const showInstallButton = Boolean(deferredPrompt && !installed && !socialPlatform)

  return (
    <aside className="pwa-experience" aria-label="Appstatus">
      {!online && (
        <div className="pwa-banner is-offline" role="status" aria-live="polite">
          <strong>Offline</strong>
          <span>Du kan fortsätta använda tidigare öppnad appvy. Moln- och nätfunktioner väntar tills nätet är tillbaka.</span>
        </div>
      )}

      {updateRegistration && (
        <div className="pwa-banner is-update" role="status" aria-live="polite">
          <div>
            <strong>Ny version hämtas</strong>
            <span>InfoOnTheGo uppdateras automatiskt. Lokal data sparas kvar.</span>
          </div>
          <button type="button" onClick={updateNow}>
            Uppdatera nu
          </button>
        </div>
      )}

      {showSocialGuide && (
        <SocialInstallGuide platform={socialPlatform} onDismiss={dismissSocialGuide} />
      )}

      {showInstallButton && (
        <div className="pwa-install-card" role="status" aria-live="polite">
          <span>Installera InfoOnTheGo för snabbare åtkomst.</span>
          <button type="button" onClick={installApp}>
            Installera appen
          </button>
        </div>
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
        updateAvailable={Boolean(updateRegistration)}
      />
    </aside>
  )
}

export default PwaExperience
