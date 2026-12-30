import { lazy, Suspense, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import AppErrorBoundary from '../AppErrorBoundary.jsx'
import BugMonitorAdminEntry from '../billing/BugMonitorAdminEntry.jsx'
import TestFeedbackPage from '../../features/testFeedback/TestFeedbackPage.jsx'
import PlanComparison from '../billing/PlanComparison.jsx'
import PlanUsagePanel from '../billing/PlanUsagePanel.jsx'
import ContractWithdrawal from '../billing/ContractWithdrawal.jsx'
import CancelSubscriptionSelfService from '../billing/CancelSubscriptionSelfService.jsx'
import { folderForCheckoutReturn } from '../../services/billing/checkoutReturn.js'
import SumUpSandboxWidget from '../billing/SumUpSandboxWidget.jsx'
import CloudStatusPanel from '../CloudStatusPanel.jsx'
import CloudSyncPanel from '../CloudSyncPanel.jsx'
import MoreHub from '../more/MoreHub.jsx'
import AccessibilityHub from '../more/AccessibilityHub.jsx'
import AnimalWorldSection from '../../features/education/AnimalWorldSection.jsx'
import PregnancyFirstYearSection from '../../features/education/PregnancyFirstYearSection.jsx'
import SignLanguageSection from '../../features/education/SignLanguageSection.jsx'
import LanguageSettingsPanel from '../LanguageSettingsPanel.jsx'
import AiHelpPanel from '../../features/aiHelp/AiHelpPanel.jsx'
import AppSection from '../app/AppSection.jsx'
import GlobalSearch from '../app/GlobalSearch.jsx'
import LazySectionFallback from '../app/LazySectionFallback.jsx'
import { resolveMoreFolderFromTarget } from '../../services/more/moreFolders.js'
import { isCustomerVisibleMoreFolder, openingMoreFolder, visibleMoreHubFolders } from '../../services/customerSurface.js'
import { sumUpSandboxRequested } from '../../services/billing/sumupWidgetMount.js'
import {
  clearLocalViktkollenData,
  requestAccountDeletion as requestAccountDeletion,
} from '../../services/accountDeletionClient.js'
import {
  readNutritionRemoteConsent,
  revokeNutritionRemoteConsent,
} from '../../services/nutritionRemoteConsent.js'
import { getAccessibilityScrollBehavior } from '../../services/accessibilityDocumentScope.js'
import CustomerAccount, { CustomerInformation, HelpInformation } from '../more/CustomerAccount.jsx'
import { PrivacyPolicyText, PurchaseTermsText } from '../legal/LegalDocuments.jsx'
import AppVersionSettings from '../AppVersionSettings.jsx'
import { AI_DEVELOPMENT_NOTICE } from '../../content/aiNotice.js'

// Loaded when the security or archive folder is first opened.
const CloudBackupPanel = lazy(() => import('../CloudBackupPanel.jsx'))

function MoreSection({
  activeSection,
  authLoading,
  email,
  healthSnapshot,
  isAdmin = false,
  isAuthenticated,
  language,
  navigationIntent,
  onReturnHome,
  onDataRestored,
  onNavigationIntentConsumed,
  onEditProfile,
  onLanguageChange,
  onOpenAiCoach,
  onOpenEar,
  onOpenEye,
  onAccountDeleted,
  onSearchNavigate,
  onSignOut,
  profileCompleteness,
  DataExportCenterComponent,
  DataImportCenterComponent,
  SyncHealthDashboardComponent,
  showInternalTools = false,
  syncStatus,
  userId,
  profile,
  ProgressSectionComponent,
  progressSectionProps,
  NutritionSectionComponent,
  nutritionSectionProps,
  nutritionNavigationIntent,
  CoachSectionComponent,
  coachSectionProps,
  WellbeingSectionComponent,
  wellbeingSectionProps,
  EconomySectionComponent,
  economySectionProps,
  weights,
}) {
  const { t } = useTranslation(['settings', 'common'])
  const DataExportCenter = DataExportCenterComponent
  const DataImportCenter = DataImportCenterComponent
  const SyncHealthDashboard = SyncHealthDashboardComponent
  const [selectedFolder, setActiveFolder] = useState(() => openingMoreFolder(navigationIntent?.targetId, isAdmin))
  const activeFolder = selectedFolder ?? (isAdmin ? null : 'installningar')
  const [returnHomeFromMat, setReturnHomeFromMat] = useState(false)
  // Choose a paid plan on Home opens Subscriptions with the plans first: no
  // free trial card, compact country box. Settings → Subscriptions is unchanged.
  const [plansOnlyRequest, setPlansOnlyRequest] = useState(
    () => navigationIntent?.plansOnly === true && openingMoreFolder(navigationIntent?.targetId, isAdmin) === 'abonnemang',
  )
  if (plansOnlyRequest && activeFolder !== 'abonnemang') setPlansOnlyRequest(false)
  const plansOnly = plansOnlyRequest && activeFolder === 'abonnemang'
  // Reported by PlanComparison before each paint: 'loading', 'ready', 'unavailable' or 'signed-out'.
  const [plansStatus, setPlansStatus] = useState('loading')
  const [statusSlot, setStatusSlot] = useState(null)
  const plansLoading = activeFolder === 'abonnemang' && plansStatus === 'loading'
  // Start every new visit to Subscriptions in the loading state again.
  if (activeFolder !== 'abonnemang' && plansStatus !== 'loading') setPlansStatus('loading')
  const [deleteConfirmation, setDeleteConfirmation] = useState('')
  const [deleteStatus, setDeleteStatus] = useState('')
  const [isDeletingAccount, setIsDeletingAccount] = useState(false)
  const [storedNutritionConsent, setStoredNutritionConsent] = useState(() => ({
    consent: readNutritionRemoteConsent(userId),
    userId,
  }))
  const nutritionRemoteConsent = storedNutritionConsent.userId === userId
    ? storedNutritionConsent.consent
    : readNutritionRemoteConsent(userId)

  useEffect(() => {
    if (activeFolder && !isCustomerVisibleMoreFolder(activeFolder, isAdmin)) {
      setActiveFolder(null)
    }
  }, [activeFolder, isAdmin])

  useEffect(() => {
    if (activeSection !== 'more') return

    // After the intent is consumed the address is read again. Back from SumUp
    // it still says #installningar, which must keep Subscriptions open.
    const targetId = navigationIntent?.targetId || folderForCheckoutReturn(String(window.location.hash || '').replace(/^#/, ''))
    const folder = openingMoreFolder(targetId, isAdmin)
    if (!folder) return

    setActiveFolder(folder)
    setReturnHomeFromMat(folder === 'mat' && navigationIntent?.returnTo === 'home')
    setPlansOnlyRequest(folder === 'abonnemang' && navigationIntent?.plansOnly === true)
    // Consume the intent so a later plain tap on Mer does not reopen this
    // folder again - it should only fire once per explicit navigation.
    onNavigationIntentConsumed?.()
  }, [activeSection, isAdmin, navigationIntent, onNavigationIntentConsumed])

  useEffect(() => {
    function syncFolderFromHash() {
      const folder = resolveMoreFolderFromTarget(String(window.location.hash || '').replace(/^#/, ''))
      if (folder && isCustomerVisibleMoreFolder(folder, isAdmin)) setActiveFolder(folder)
    }

    window.addEventListener('hashchange', syncFolderFromHash)
    return () => window.removeEventListener('hashchange', syncFolderFromHash)
  }, [isAdmin])

  useEffect(() => {
    if (activeSection !== 'more' || !activeFolder) return

    const targetId = navigationIntent?.targetId || String(window.location.hash || '').replace(/^#/, '')
    if (!targetId || targetId === activeFolder) return

    const scrollToTarget = () => {
      document.getElementById(targetId)?.scrollIntoView({ behavior: getAccessibilityScrollBehavior(), block: 'start' })
    }

    const timers = [80, 240, 480].map((delay) => window.setTimeout(scrollToTarget, delay))
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [activeFolder, activeSection, navigationIntent])

  async function handleCheckDeletionReadiness() {
    setIsDeletingAccount(true)
    setDeleteStatus('')

    const result = await requestAccountDeletion({ mode: 'dry-run' })
    setIsDeletingAccount(false)
    setDeleteStatus(result.ok
      ? t('deletionDryRunOk')
      : result.error?.safeMessage || t('deletionCheckFailed'))
  }

  async function handleDeleteAccount() {
    const confirmPhrase = t('deleteConfirmPhrase')
    if (deleteConfirmation.trim().toLocaleLowerCase('sv-SE') !== confirmPhrase.toLocaleLowerCase('sv-SE')) {
      setDeleteStatus(t('writeExactDeletePhrase', { phrase: confirmPhrase }))
      return
    }

    setIsDeletingAccount(true)
    setDeleteStatus('')
    const result = await requestAccountDeletion({ mode: 'account' })
    setIsDeletingAccount(false)

    if (!result.ok) {
      setDeleteStatus(result.error?.safeMessage || t('deleteFailed'))
      return
    }

    const localResult = clearLocalViktkollenData()
    setDeleteStatus(localResult.ok
      ? t('deleteSuccess')
      : t('deletePartialLocal'))
    await onAccountDeleted?.()
  }

  function handleBackToHub() {
    const goHome = (!isAdmin && activeFolder === 'installningar') || (activeFolder === 'mat' && returnHomeFromMat)
    setReturnHomeFromMat(false)
    setActiveFolder(null)
    const hash = String(window.location.hash || '').replace(/^#/, '')
    if (resolveMoreFolderFromTarget(hash) && hash !== 'app-section-more') {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}#app-section-${goHome ? 'home' : 'more'}`,
      )
    }
    if (goHome) onReturnHome?.()
  }

  function handleRevokeNutritionRemoteConsent() {
    setStoredNutritionConsent({
      consent: revokeNutritionRemoteConsent(userId),
      userId,
    })
  }

  return (
    <AppSection
      activeSection={activeSection}
      id="more"
      label={t('sectionLabel')}
    >
      <MoreHub
        activeFolder={activeFolder}
        folders={visibleMoreHubFolders(isAdmin)}
        isAdmin={isAdmin}
        isAuthenticated={isAuthenticated}
        syncStatus={syncStatus}
        onBack={handleBackToHub}
        onOpen={(folderId) => {
          setReturnHomeFromMat(false)
          if (isCustomerVisibleMoreFolder(folderId, isAdmin)) setActiveFolder(folderId)
        }}
        onOpenEye={onOpenEye}
      >
        {sumUpSandboxRequested(window.location.search) ? (
          <SumUpSandboxWidget authLoading={authLoading} isAuthenticated={isAuthenticated} />
        ) : null}
        {activeFolder === 'mat' && (
          <AppErrorBoundary area="nutrition" resetKey={`${healthSnapshot?.date}-${weights.length}`} title={t('nutritionError')}>
            {NutritionSectionComponent && (
              <NutritionSectionComponent
                {...nutritionSectionProps}
                onCalendarBack={handleBackToHub}
                activeSection="nutrition"
                navigationIntent={nutritionNavigationIntent || navigationIntent}
              />
            )}
          </AppErrorBoundary>
        )}

        {activeFolder === 'ai-coach' && (
          <>
          <article className="panel" id="ai-coach">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">{t('folders.coach.eyebrow', { defaultValue: 'AI' })}</p>
                <h2>{t('folders.coach.title', { defaultValue: 'AI Coach' })}</h2>
              </div>
            </div>
            <p>{t('folders.coach.body', { defaultValue: 'Öppna den fullständiga AI Coach-ytan. Historik och state delas med Hem och Redo!.' })}</p>
            <button className="primary-button" type="button" onClick={() => onOpenAiCoach?.()}>
              {t('folders.coach.open', { defaultValue: 'Öppna AI Coach' })}
            </button>
          </article>
          {CoachSectionComponent && (
            <AppErrorBoundary area="coach" resetKey={userId} title={t('coachError')}>
              <CoachSectionComponent
                {...coachSectionProps}
                activeSection="coach"
              />
            </AppErrorBoundary>
          )}
          </>
        )}

        {activeFolder === 'ma-bra' && WellbeingSectionComponent && (
          <AppErrorBoundary area="wellbeing" resetKey={userId} title={t('wellbeingError')}>
            <WellbeingSectionComponent
              {...wellbeingSectionProps}
              activeSection="wellbeing"
              t={t}
            />
          </AppErrorBoundary>
        )}

        {activeFolder === 'ekonomi' && EconomySectionComponent && (
          <AppErrorBoundary area="economy" resetKey={userId} title={t('economyError')}>
            <Suspense fallback={<LazySectionFallback />}>
              <EconomySectionComponent
                {...economySectionProps}
                activeSection="economy"
              />
            </Suspense>
          </AppErrorBoundary>
        )}

        {activeFolder === 'sign-language' && (
          <AppErrorBoundary area="sign-language" resetKey={userId} title={t('signLanguageError')}>
            <SignLanguageSection onOpenAiCoach={onOpenAiCoach} />
          </AppErrorBoundary>
        )}

        {activeFolder === 'animal-world' && (
          <AppErrorBoundary area="animal-world" resetKey={userId} title={t('animalWorldError')}>
            <AnimalWorldSection />
          </AppErrorBoundary>
        )}

        {activeFolder === 'pregnancy-first-year' && (
          <AppErrorBoundary area="pregnancy-first-year" resetKey={userId} title={t('pregnancyFirstYearError')}>
            <PregnancyFirstYearSection />
          </AppErrorBoundary>
        )}

        {activeFolder === 'accessibility' && <AccessibilityHub onOpenEar={onOpenEar} onOpenEye={onOpenEye} />}

        {activeFolder === 'testa-viktkollen' && (
          <AppErrorBoundary area="test-feedback" resetKey={userId} title="Testa InfoOnTheGo kunde inte visas">
            <TestFeedbackPage key={userId || 'signed-out'} isAuthenticated={isAuthenticated} />
          </AppErrorBoundary>
        )}

        {activeFolder === 'sakerhet-backup' && (
          <AppErrorBoundary
            area="cloud"
            resetKey={userId}
            title={t('cloudError')}
          >
            <CloudStatusPanel isAuthenticated={isAuthenticated} />
            <CloudSyncPanel
              isAuthenticated={isAuthenticated}
              onDataChanged={onDataRestored}
              userId={userId}
            />
            <Suspense fallback={null}>
              <CloudBackupPanel
                isAuthenticated={isAuthenticated}
                onDataRestored={onDataRestored}
                variant="security"
              />
            </Suspense>
          </AppErrorBoundary>
        )}

        {activeFolder === 'import-export' && DataExportCenter && DataImportCenter && (
          <Suspense fallback={<LazySectionFallback />}>
            <DataImportCenter
              onDataImported={onDataRestored}
              userId={userId}
            />
            <DataExportCenter userId={userId} />
          </Suspense>
        )}

        {activeFolder === 'mal-framsteg' && (
          <AppErrorBoundary area="progress" resetKey={`${healthSnapshot?.date}-${weights.length}`} title={t('goalsProgressError')}>
            {ProgressSectionComponent && (
              <ProgressSectionComponent
                {...progressSectionProps}
                activeSection="progress"
                navigationIntent={navigationIntent}
              />
            )}
          </AppErrorBoundary>
        )}

        {activeFolder === 'arkiv-historik' && (
          <AppErrorBoundary
            area="archive"
            resetKey={userId}
            title={t('archiveError')}
          >
            <Suspense fallback={null}>
              <CloudBackupPanel
                isAuthenticated={isAuthenticated}
                onDataRestored={onDataRestored}
                variant="archive"
              />
            </Suspense>
            {showInternalTools && SyncHealthDashboard && (
              <Suspense fallback={null}>
                <SyncHealthDashboard
                  isAuthenticated={isAuthenticated}
                  onDataChanged={onDataRestored}
                  userId={userId}
                />
              </Suspense>
            )}
          </AppErrorBoundary>
        )}

        {activeFolder === 'abonnemang' && (
          // #236: Abonnemang lives under Inställningar. The existing panels are
          // moved here unchanged (plan, quota, trial, plan choice, cancellation).
          // The view heading above already says Subscriptions; no second heading.
          <article className={`panel account-settings-panel subscriptions-panel${plansOnly ? ' is-choose-plan' : ''}${plansLoading ? ' is-loading' : ''}`} id="abonnemang" aria-label={t('subscriptionTitle')} aria-busy={plansLoading || undefined}>
            {/* The payment status after SumUp (waiting, failed) is placed here,
                first on the page (30 Dec 2026). */}
            <div className="subscriptions-status-slot" ref={setStatusSlot} />
            {plansOnly ? null : <PlanUsagePanel authLoading={authLoading} isAdmin={isAdmin} isAuthenticated={isAuthenticated} userId={userId} />}
            {/* Loading (29 Dec 2026): until the plans are loaded the page shows the
                approved loading line (small spinner, "Loading subscription…")
                and nothing else, so it never opens as a half view with only
                Withdraw from the contract. Admins keep their own loading text. */}
            {plansLoading && !isAdmin ? <p className="subscriptions-loading" role="status">{t('billing.loading')}</p> : null}
            {/* Unique keys (28 Dec 2026): PlanComparison and ContractWithdrawal both
                used key={userId} in this article. Two siblings with the same key let
                React keep an old copy, so the whole payment section could appear twice. */}
            <PlanComparison key={`plans-${userId}`} authLoading={authLoading} isAdmin={isAdmin} isAuthenticated={isAuthenticated} onStatusChange={setPlansStatus} statusSlot={statusSlot} userId={userId} />
            {/* Order (27 Dec 2026): Cancel subscription when relevant, then Withdraw
                from the contract. Both wait for the plans; when the plans cannot be
                loaded they are shown, so withdrawal always stays reachable. */}
            {/* Customers turn off auto-renewal in Current plan (30 Dec 2026); the
                same cancellation stays a separate section for admins. */}
            {plansLoading || !isAdmin ? null : <CancelSubscriptionSelfService isAuthenticated={isAuthenticated} />}
            {plansLoading ? null : <ContractWithdrawal key={`withdrawal-${userId}`} isAuthenticated={isAuthenticated} />}
          </article>
        )}

        {activeFolder === 'installningar' && (
          <article className={isAdmin ? 'panel account-settings-panel' : 'account-settings-panel customer-account'} id="installningar">
            {isAdmin ? (
              <>
                <div className="panel-heading">
                  <div>
                    <p className="eyebrow">{t('accountEyebrow')}</p>
                    <h2>{t('accountTitle')}</h2>
                  </div>
                </div>

                <p className="account-email">
                  {t('signedInAs')} <strong>{email || t('unknownEmail')}</strong>
                </p>

                <p>
                  <button className="secondary-button" type="button" onClick={() => setActiveFolder('abonnemang')}>{t('subscriptionTitle')}</button>
                </p>

                <div className="app-information">
                  <h3>{t('profileBasis')}</h3>
                  <p>
                    {profile?.displayName || profile?.name || t('unnamedProfile')} · {t(['gain', 'loss', 'maintain'].includes(profile?.weightDirection) ? `weightDirections.${profile.weightDirection}` : 'goalMissing')} · {t(['high', 'light', 'low', 'moderate'].includes(profile?.activityLevel) ? `activityLevels.${profile.activityLevel}` : 'activityMissing')}
                  </p>
                  <p>
                    {profileCompleteness?.missing?.[0]?.id
                      ? t(`profileActions.${profileCompleteness.missing[0].id}`, { defaultValue: profileCompleteness.nextBestAction || t('profileAnytime') })
                      : t('profileActions.complete', { defaultValue: profileCompleteness?.nextBestAction || t('profileAnytime') })}
                  </p>
                </div>

                <div className="app-information">
                  <h3>{t('remoteImageAnalysis')}</h3>
                  <p>
                    {nutritionRemoteConsent.granted
                      ? t('remoteGrantedSince', { date: nutritionRemoteConsent.grantedAt.slice(0, 10) })
                      : t('remoteNotGranted')}
                  </p>
                  <button
                    className="secondary-button"
                    type="button"
                    onClick={handleRevokeNutritionRemoteConsent}
                    disabled={!nutritionRemoteConsent.granted}
                  >
                    {t('revokeConsent')}
                  </button>
                </div>



                <div className="app-information">
                  <AiHelpPanel key={userId || 'signed-out'} />
                </div>

                <div className="app-information">
                  <h3>{t('appSettingsDevices')}</h3>
                  <p>
                    {syncStatus?.currentDevice?.deviceLabel || t('thisDevice')}
                    {syncStatus?.currentDevice?.platform ? ` · ${syncStatus.currentDevice.platform}` : ''}
                    {syncStatus?.currentDevice?.browser ? ` · ${syncStatus.currentDevice.browser}` : ''}
                    {syncStatus?.currentDevice?.appMode ? ` · ${syncStatus.currentDevice.appMode}` : ''}
                  </p>
                  <p>
                    {syncStatus?.enabled === false
                      ? t('localOnly')
                      : t('localAndCloud')}
                  </p>
                </div>

                <div className="app-information">
                  <h3>{t('searchInApp')}</h3>
                  <GlobalSearch onNavigate={onSearchNavigate} />
                </div>

              </>
            ) : (
              <CustomerAccount
                email={email || t('unknownEmail')}
                onSubscription={() => setActiveFolder('abonnemang')}
              />
            )}

            <HelpInformation />

            <AccountInformation isAdmin={isAdmin} t={t} />

            <div className="account-settings-actions">
              {isAdmin && (
                <button
                  className="secondary-button"
                  type="button"
                  onClick={onEditProfile}
                >
                  {t('editProfile')}
                </button>
              )}

              <button
                className="secondary-button account-signout-button"
                type="button"
                onClick={onSignOut}
                disabled={authLoading}
              >
                {authLoading ? t('common:loggingOut') : t('common:actions.signOut')}
              </button>
            </div>

            {isAdmin && isAuthenticated ? <BugMonitorAdminEntry key={userId || 'signed-out'} /> : null}

            {isAdmin && (
              <div className="app-information">
                <h3>{t('aboutTitle')}</h3>
                <p>
                  {t('aboutBody')}
                </p>
                <AppVersionSettings />
              </div>
            )}

            <details className="account-danger-zone">
              <summary>{t('deleteAccountData')}</summary>
              <div className="account-deletion-panel">
                <p>
                  {t('deleteAccountHelp')}
                </p>
                <button
                  className="secondary-button"
                  type="button"
                  onClick={handleCheckDeletionReadiness}
                  disabled={authLoading || isDeletingAccount || !isAuthenticated}
                >
                  {t('checkDeletionStatus')}
                </button>
                <label>
                  {t('confirmDeleteLabel')}
                  <input
                    value={deleteConfirmation}
                    onChange={(event) => setDeleteConfirmation(event.target.value)}
                    disabled={authLoading || isDeletingAccount || !isAuthenticated}
                  />
                </label>
                <button
                  className="secondary-button account-delete-button"
                  type="button"
                  onClick={handleDeleteAccount}
                  disabled={authLoading || isDeletingAccount || !isAuthenticated}
                >
                  {isDeletingAccount ? t('deleting') : t('deleteAccount')}
                </button>
                {deleteStatus && (
                  <p className="settings-confirmation" role="status">
                    {deleteStatus}
                  </p>
                )}
              </div>
            </details>
          </article>
        )}
      </MoreHub>
    </AppSection>
  )
}

export default MoreSection

function AccountInformation({ isAdmin, t }) {
  const terms = <PurchaseTermsText t={t} />
  const privacy = <PrivacyPolicyText t={t} />
  const company = (
    <>
      <p>{t('company.intro')}</p>
      <p>{AI_DEVELOPMENT_NOTICE}</p>
      {!isAdmin && <AppVersionSettings />}
      <p><strong>{t('legal.provider')}:</strong> AppsOnTheGo</p>
      <p><strong>{t('company.name')}:</strong> Hassan Kayed</p>
      <p><strong>{t('company.address')}:</strong> Harlyckegatan 5 C, 256 58 Helsingborg</p>
      <p><strong>{t('legal.emailLabel')}:</strong> <a href="mailto:support@appsonthego.se">support@appsonthego.se</a></p>
      <p><strong>{t('company.registrationNumber')}:</strong> 8308080756</p>
    </>
  )
  if (!isAdmin) return <CustomerInformation terms={terms} privacy={privacy} company={company} />

  return (
    <section className="app-information" aria-labelledby="terms-privacy-heading">
      <h3 id="terms-privacy-heading">{t('legal.title')}</h3>
      <details>
        <summary style={{ cursor: 'pointer', fontWeight: 700 }}>{t('legal.terms')}</summary>
        {terms}
      </details>

      <details id="privacy-policy">
        <summary style={{ cursor: 'pointer', fontWeight: 700 }}>{t('legal.privacy')}</summary>
        {privacy}
      </details>

      <details aria-label={t('company.aria')}>
        <summary style={{ cursor: 'pointer', fontWeight: 700 }}>{t('company.title')}</summary>
        {company}
      </details>
    </section>
  )
}
