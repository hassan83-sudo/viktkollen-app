import { useEffect, useState } from 'react'
import { releaseAllCameraStreams } from '../../shared/camera/cameraLifecycle.js'
import { createPortal } from 'react-dom'

import { getFeatureFlags, isFeatureEnabled } from '../../featureRegistry.js'
import { getSmartCameraMode } from '../smartCameraModes.js'
import { isCustomerVisibleSmartCameraMode } from '../../../services/customerSurface.js'
import SmartCameraHub from './SmartCameraHub.jsx'
import SmartCameraObjectBank from './SmartCameraObjectBank.jsx'
import SmartCameraChecklists from './SmartCameraChecklists.jsx'
import SmartCameraModeViews from './SmartCameraModeViews.jsx'
import SmartCameraPrivacyCard from './SmartCameraPrivacyCard.jsx'
import SubscriptionGate from '../../../components/billing/SubscriptionGate.jsx'
import { galleryCopy } from './natureGallery.js'
import { isNatureScanBusy } from './natureScanActivity.js'

function PaidCameraTest({ children, onBack }) {
  return <SubscriptionGate onBack={onBack}>{children}</SubscriptionGate>
}

export default function SmartCameraStage({
  adapters = {},
  featureFlags,
  isAdmin = false,
  initialMode = '',
  isMicrophoneActive = false,
  onClose,
  onSurfaceChange,
  onVoiceCleanup,
  voiceBar = null,
}) {
  const flags = featureFlags || getFeatureFlags()
  const [modeId, setModeId] = useState(
    isCustomerVisibleSmartCameraMode(initialMode, isAdmin)
      ? initialMode
      : (isAdmin ? '' : 'nature'),
  )
  const [cameraActive, setCameraActive] = useState(false)
  const [confirmLeave, setConfirmLeave] = useState(false)
  const mode = ['eyes', 'object-scan'].includes(modeId) ? null : getSmartCameraMode(modeId, flags)
  const selectMode = (id) => {
    if (!id || isCustomerVisibleSmartCameraMode(id, isAdmin)) setModeId(id)
  }
  const backToHub = () => setModeId('')
  // onHome reuses Back to Home in the header (leave, defined below; called later).
  const modeView = mode && <SmartCameraModeViews adapters={adapters} mode={mode} voiceBar={voiceBar} onBack={backToHub} onCameraActive={setCameraActive} onHome={() => leave()} />
  // Min garderob (#227) has its own simplified header and no privacy cards.
  const natureMode = modeId === 'nature'
  const wardrobeMode = modeId === 'outfit'
  const compactChecklist = !isAdmin && modeId === 'checklists-bank'
  const subscriptionMode = ['outfit', 'grooming', 'items', 'pack', 'get-ready', 'carry-lists', 'last-check', 'routines'].includes(modeId)
  const natureCopy = natureMode ? galleryCopy() : null
  // Back to Home during a running analysis asks first (30 Dec 2026). Continue
  // scanning only closes the question; the analysis keeps running.
  const leave = () => {
    if (natureMode && isNatureScanBusy()) setConfirmLeave(true)
    else onClose?.()
  }

  useEffect(() => () => {
    releaseAllCameraStreams()
  }, [])

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    onSurfaceChange?.('smart-camera')

    function onKeyDown(event) {
      if (event.key === 'Escape') {
        if (modeId) setModeId('')
        else onClose?.()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
      onSurfaceChange?.('coach')
      onVoiceCleanup?.()
    }
  }, [modeId, onClose, onSurfaceChange, onVoiceCleanup])

  const overlay = typeof document === 'undefined' ? null : document.body
  if (!overlay || !isFeatureEnabled('smartCamera', flags)) return null

  return createPortal(
    <div className="smart-camera-stage" role="dialog" aria-labelledby="smart-camera-title" aria-modal="true">
      <div className="smart-camera-stage-bar">
        <h1 id="smart-camera-title">{compactChecklist ? 'Checklistor' : natureMode ? natureCopy.scanTitle : wardrobeMode ? 'Min garderob' : 'Vardagshjälp'}</h1>
        <p className="smart-camera-hw-indicator" aria-live="polite">
          {cameraActive && <span className="is-camera">{natureMode ? '● Camera on' : '● Kamera aktiv'}</span>}
          {isMicrophoneActive && <span className="is-mic">● Mikrofon aktiv</span>}
        </p>
        {!compactChecklist && <button className="overview-body-scan-close" type="button" onClick={natureMode ? leave : onClose}>{natureMode ? natureCopy.backToHome : 'Stäng'}</button>}
      </div>
      <div className="smart-camera-stage-body">
        {modeId === 'object-bank'
          ? <SmartCameraObjectBank onBack={() => setModeId('')} onOpenChecklists={() => setModeId('checklists-bank')} />
          : modeId === 'checklists-bank' || modeId === 'personal-care'
            ? <SubscriptionGate key={modeId} feature={modeId === 'personal-care' ? 'personalCare' : 'checklists'} onBack={backToHub}><SmartCameraChecklists compact={compactChecklist} personalCare={modeId === 'personal-care'} onBack={backToHub} onOpenBank={() => setModeId('object-bank')} /></SubscriptionGate>
            : mode?.id === 'forgotten'
              ? <PaidCameraTest onBack={backToHub}>{modeView}</PaidCameraTest>
              : subscriptionMode ? <SubscriptionGate key={modeId} onBack={backToHub}>{modeView}</SubscriptionGate>
                : modeView || <SmartCameraHub flags={flags} isAdmin={isAdmin} onSelectMode={selectMode} />}
        {compactChecklist && <button type="button" className="secondary-button" onClick={onClose}>← Tillbaka</button>}
        {/* Nature scan for customers: the compact consent replaces these three boxes. */}
        {!wardrobeMode && !compactChecklist && !(natureMode && !isAdmin) && <SmartCameraPrivacyCard
          aiReceivesFrame={natureMode}
          audioToServer={mode?.id === 'ai-ear'}
          cameraActive={cameraActive}
          language={natureMode ? 'en' : 'sv'}
          savedLabels={natureMode ? ['The image is sent to an AI provider (Google or OpenAI) for analysis and may be subject to external storage.', 'For identified species or groups, only the scientific name (never your photo) is looked up in GBIF (gbif.org) to show a reference photo and, for species, facts.'] : ['Checklistor, rutiner och objektplatser sparas lokalt om du redigerar dem.']}
          voiceToAi={isMicrophoneActive || mode?.id === 'ask-ai'}
        />}
      </div>
      {confirmLeave ? (
        <div className="nature-leave-backdrop">
          <div className="nature-leave-dialog" role="alertdialog" aria-modal="true" aria-labelledby="nature-leave-title">
            <h2 id="nature-leave-title">{natureCopy.cancelScanTitle}</h2>
            <div className="nature-leave-actions">
              <button className="nature-leave-continue" type="button" autoFocus onClick={() => setConfirmLeave(false)}>{natureCopy.continueScanning}</button>
              <button className="nature-leave-home" type="button" onClick={() => { setConfirmLeave(false); onClose?.() }}>{natureCopy.backToHome}</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>,
    overlay,
  )
}
