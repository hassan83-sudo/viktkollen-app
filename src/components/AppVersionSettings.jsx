import { checkAppRelease, requestAppReleaseUpdate, runningRelease, setAppReleaseMessage, useAppRelease } from '../services/appRelease.js'
import { PWA_APP_VERSION } from '../registerServiceWorker.js'

export default function AppVersionSettings() {
  const { status, available, message } = useAppRelease()
  const build = runningRelease?.buildId?.slice(0, 8)
  return (
    <div className="app-version-settings">
      <p><strong>App version:</strong> {PWA_APP_VERSION}{build ? ' (' + build + ')' : ''}</p>
      <button type="button" className="secondary-button" disabled={status === 'checking'} onClick={() => {
        setAppReleaseMessage('')
        void checkAppRelease()
      }}>
        {status === 'checking' ? 'Checking…' : 'Check for updates'}
      </button>
      {available && <button type="button" className="secondary-button" onClick={requestAppReleaseUpdate}>Update now</button>}
      <p role="status" aria-live="polite">
        {message || (status === 'error' ? 'Could not check for updates. Please try again.' : status === 'ready'
          ? (available ? 'New version available' : 'Your app is up to date') : '')}
      </p>
    </div>
  )
}
