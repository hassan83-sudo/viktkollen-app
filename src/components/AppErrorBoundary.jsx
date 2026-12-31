import { Component } from 'react'
import { getSafeErrorMessage, isChunkLoadError, logAppError, normalizeAppError } from '../services/appErrorService.js'
import { getAccessibilityScrollBehavior } from '../services/accessibilityDocumentScope.js'
import { waitForPendingHomeFoodScanSave } from '../services/nutritionScanHomeCapture.js'
import { releaseLabel } from '../services/bugMonitor/releaseLabel.js'
import { noteReloadReason } from '../services/startupDiagnostics.js'

const chunkRecoveryPrefix = 'viktkollen.chunkRecovery'

function goHome() {
  if (typeof window === 'undefined') return

  window.location.hash = '#hem'
  const scrollContainer = document.querySelector('.app-scroll-container')

  if (scrollContainer) {
    scrollContainer.scrollTo({ behavior: getAccessibilityScrollBehavior(), top: 0 })
    return
  }

  window.scrollTo?.({ behavior: getAccessibilityScrollBehavior(), top: 0 })
}

class AppErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = {
      error: null,
      resetCount: 0,
    }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, errorInfo) {
    logAppError(error, {
      area: this.props.area || 'app',
      componentStack: errorInfo?.componentStack || '',
    })
    if (this.props.enableChunkRecovery !== false && isChunkLoadError(error)) {
      this.tryChunkRecovery()
    }
  }

  componentDidUpdate(previousProps) {
    if (previousProps.resetKey !== this.props.resetKey && this.state.error) {
      this.reset()
    }
  }

  reset = () => {
    this.setState((current) => ({
      error: null,
      resetCount: current.resetCount + 1,
    }))
  }

  reload = () => {
    if (typeof window !== 'undefined') {
      noteReloadReason('error-retry')
      window.location.reload()
    }
  }

  tryChunkRecovery = () => {
    if (typeof window === 'undefined') return
    // One automatic reload per running build and browser session (Sprint 4A:
    // the real build, not the unset VITE_APP_VERSION). A new build after the
    // reload gets one attempt of its own; sessionStorage stops any loop.
    const version = releaseLabel() || import.meta.env.VITE_APP_VERSION || '0.0.0'
    const key = `${chunkRecoveryPrefix}.${version}`

    try {
      if (window.sessionStorage?.getItem(key)) return
      window.sessionStorage?.setItem(key, new Date().toISOString())
      // En matbild från Hem-kameran ska hinna sparas, så att matscannern kan
      // öppnas med den efter omladdningen.
      waitForPendingHomeFoodScanSave().then(() => {
        window.setTimeout(() => {
          noteReloadReason('chunk')
          window.location.reload()
        }, 50)
      })
    } catch {
      // If sessionStorage is unavailable, keep the safe fallback visible.
    }
  }

  goHome = () => {
    this.reset()
    goHome()
    this.props.onGoHome?.()
  }

  render() {
    if (!this.state.error) {
      return this.props.children
    }

    const title = this.props.title || 'Något gick fel'
    const normalized = normalizeAppError(this.state.error, { area: this.props.area || 'render' })
    const message = getSafeErrorMessage(this.state.error, { area: this.props.area || 'render' })

    return (
      <section className="panel app-error-boundary" role="alert" aria-live="assertive">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">InfoOnTheGo</p>
            <h2>{title}</h2>
          </div>
        </div>
        <p className="settings-note">{message}</p>
        {normalized.safeCategory === 'chunkLoad' && (
          <p className="estimate-note">
            Om appen nyligen uppdaterades försöker InfoOnTheGo återhämta den här vyn en gång utan att radera data.
          </p>
        )}
        <p className="estimate-note">Fel-id: {normalized.technicalCode}</p>
        {import.meta.env.DEV && normalized.diagnosticMessage && (
          <p className="estimate-note">Utvecklingsdetalj: {normalized.diagnosticMessage}</p>
        )}
        <div className="button-row">
          <button type="button" onClick={this.reset}>
            Försök igen
          </button>
          <button className="secondary-button" type="button" onClick={this.reload}>
            Ladda om appen
          </button>
          <button className="secondary-button" type="button" onClick={this.goHome}>
            Gå till startsidan
          </button>
        </div>
      </section>
    )
  }
}

export default AppErrorBoundary
